'use client'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '@/components/Icon'
import { VideoPlayer } from './VideoPlayer'
import { startVideo, finishVideo, removeVideo } from '@/app/actions/videos'
import { AUDIO_BITS, RECORD_MAX_SECONDS, VIDEO_BITS, baseType, clock, fileProblem, pickRecorderType, sizeText, type VideoKind } from '@/lib/app/video'
import '@/app/video.css'

export type ReplyVideo = { id: string; duration_s: number; size_bytes: number }
type Take = { blob: Blob; url: string; seconds: number; kind: VideoKind; type: string }
type Stage = 'idle' | 'camera' | 'recording' | 'take' | 'uploading'

// The coach's video for one check-in reply: record with the camera, record the screen with their voice (and,
// if they like, their camera in a floating bubble), or choose a clip. Nothing leaves the browser until the
// coach presses "Use this video"; then it goes straight to private storage and shows here, ready to send.
export function VideoRecorder({ ws, checkinId, clientFirst, initial, onChange, onBusy }: {
  ws: string; checkinId: string; clientFirst: string
  initial: ReplyVideo | null
  onChange: (v: ReplyVideo | null) => void
  // Why the reply can't be sent yet (recording, an unused take, uploading), or null.
  onBusy: (reason: string | null) => void
}) {
  const [video, setVideo] = useState<ReplyVideo | null>(initial)
  const [stage, setStage] = useState<Stage>('idle')
  const [take, setTake] = useState<Take | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [paused, setPaused] = useState(false)
  const [progress, setProgress] = useState(0)
  const [bubble, setBubble] = useState(false)
  const [canScreen, setCanScreen] = useState(false)
  const [canRecord, setCanRecord] = useState(true)
  const live = useRef<HTMLVideoElement>(null)
  const bubbleEl = useRef<HTMLVideoElement>(null)
  const fileIn = useRef<HTMLInputElement>(null)
  const streams = useRef<MediaStream[]>([])
  const rec = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const clockRef = useRef({ started: 0, pausedFor: 0, pausedAt: 0 })
  const kindRef = useRef<VideoKind>('camera')
  const xhr = useRef<XMLHttpRequest | null>(null)

  useEffect(() => {
    setCanScreen(typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent))
    setCanRecord(typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia)
  }, [])
  useEffect(() => {
    onBusy(stage === 'camera' || stage === 'recording' ? 'Finish or discard your video recording first.'
      : stage === 'take' ? 'Press Use this video, or discard the recording, before sending.'
      : stage === 'uploading' ? 'Your video is still uploading. Wait for it to finish, then send.' : null)
  }, [stage]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { stopAll(); xhr.current?.abort() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (take) URL.revokeObjectURL(take.url) }, [take])
  // Leaving mid-recording or mid-upload asks first.
  useEffect(() => {
    if (stage !== 'recording' && stage !== 'uploading' && stage !== 'take') return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [stage])

  // The camera preview follows the open camera (the element appears once the stage changes).
  useEffect(() => {
    const v = live.current, s = streams.current[0]
    if ((stage === 'camera' || stage === 'recording') && v && s && v.srcObject !== s && kindRef.current === 'camera') {
      v.srcObject = s; void v.play().catch(() => {})
    }
  }, [stage])

  // The timer, and the automatic stop at the time limit.
  useEffect(() => {
    if (stage !== 'recording') return
    const t = setInterval(() => {
      const c = clockRef.current
      const s = ((c.pausedAt || Date.now()) - c.started - c.pausedFor) / 1000
      setElapsed(s)
      if (s >= RECORD_MAX_SECONDS) stopRecording()
    }, 250)
    return () => clearInterval(t)
  }, [stage]) // eslint-disable-line react-hooks/exhaustive-deps

  function stopAll() {
    for (const s of streams.current) for (const t of s.getTracks()) t.stop()
    streams.current = []
    if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => {})
    if (live.current) live.current.srcObject = null
    if (bubbleEl.current) bubbleEl.current.srcObject = null
  }

  const denied = (e: unknown) => {
    const name = (e as { name?: string })?.name
    if (name === 'NotAllowedError' || name === 'SecurityError') return 'Your browser blocked the camera, microphone or screen. Allow it in the address bar, then try again.'
    if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera or microphone was found.'
    if (name === 'AbortError') return null
    return "We couldn't start recording on this device. You can choose a video file instead."
  }

  async function openCamera() {
    setMsg(null)
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }, audio: { echoCancellation: true, noiseSuppression: true } })
      streams.current = [s]
      kindRef.current = 'camera'
      setStage('camera')
    } catch (e) { stopAll(); setMsg(denied(e)) }
  }

  async function recordScreen() {
    setMsg(null)
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 24 } }, audio: false })
      streams.current = [screen]
      let mic: MediaStream | null = null
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: bubble ? { width: { ideal: 480 }, height: { ideal: 480 }, facingMode: 'user' } : false })
        streams.current.push(mic)
      } catch (e) {
        stopAll(); setMsg(denied(e) ?? 'Allow the microphone so your client can hear you.'); return
      }
      // The floating bubble: the camera in a picture-in-picture window, which the screen recording picks up.
      if (bubble && mic.getVideoTracks().length && bubbleEl.current) {
        bubbleEl.current.srcObject = new MediaStream(mic.getVideoTracks())
        try { await bubbleEl.current.play(); await bubbleEl.current.requestPictureInPicture() } catch { /* the recording still works without it */ }
      }
      kindRef.current = 'screen'
      // Pressing the browser's own "Stop sharing" ends the recording.
      screen.getVideoTracks()[0]?.addEventListener('ended', () => stopRecording())
      begin(new MediaStream([...screen.getVideoTracks(), ...mic.getAudioTracks()]))
    } catch (e) { stopAll(); setMsg(denied(e)) }
  }

  function begin(stream: MediaStream) {
    const type = pickRecorderType((t) => MediaRecorder.isTypeSupported(t))
    let r: MediaRecorder
    try {
      r = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: VIDEO_BITS, audioBitsPerSecond: AUDIO_BITS })
    } catch { stopAll(); setStage('idle'); setMsg("This browser can't record video. You can choose a video file instead."); return }
    chunks.current = []
    r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data) }
    r.onstop = () => {
      const c = clockRef.current
      const seconds = Math.min(RECORD_MAX_SECONDS, ((c.pausedAt || Date.now()) - c.started - c.pausedFor) / 1000)
      const t = baseType(r.mimeType) ?? baseType(type) ?? 'video/webm'
      const blob = new Blob(chunks.current, { type: t })
      stopAll()
      rec.current = null
      if (blob.size < 1000 || seconds < 1) { setStage('idle'); setMsg('That recording was too short. Try again.'); return }
      setTake({ blob, url: URL.createObjectURL(blob), seconds, kind: kindRef.current, type: t })
      setStage('take')
    }
    rec.current = r
    clockRef.current = { started: Date.now(), pausedFor: 0, pausedAt: 0 }
    setElapsed(0); setPaused(false)
    r.start(1000)
    setStage('recording')
  }

  function startCameraRecording() {
    const s = streams.current[0]
    if (s) begin(s)
  }
  function stopRecording() {
    const r = rec.current
    if (r && r.state !== 'inactive') r.stop()
  }
  function togglePause() {
    const r = rec.current
    if (!r) return
    const c = clockRef.current
    if (r.state === 'recording') { r.pause(); c.pausedAt = Date.now(); setPaused(true) }
    else if (r.state === 'paused') { r.resume(); c.pausedFor += Date.now() - c.pausedAt; c.pausedAt = 0; setPaused(false) }
  }
  function cancel() {
    if (rec.current) { rec.current.onstop = null; if (rec.current.state !== 'inactive') rec.current.stop(); rec.current = null }
    stopAll(); setTake(null); setStage('idle')
  }

  async function chooseFile(f: File | undefined) {
    setMsg(null)
    if (!f) return
    const seconds = await new Promise<number | null>((resolve) => {
      const v = document.createElement('video')
      const url = URL.createObjectURL(f)
      v.preload = 'metadata'; v.muted = true
      v.onloadedmetadata = () => { const d = v.duration; URL.revokeObjectURL(url); resolve(Number.isFinite(d) ? d : null) }
      v.onerror = () => { URL.revokeObjectURL(url); resolve(null) }
      // Some files never report their length; go on without it after a moment.
      setTimeout(() => resolve(null), 4000)
      v.src = url
    })
    const problem = fileProblem(f, seconds)
    if (problem) { setMsg(problem); return }
    setTake({ blob: f, url: URL.createObjectURL(f), seconds: seconds ?? 60, kind: 'upload', type: baseType(f.type)! })
    setStage('take')
  }

  async function upload() {
    if (!take) return
    setMsg(null); setProgress(0); setStage('uploading')
    const s = await startVideo(ws, checkinId, { mime: take.type, size: take.blob.size, duration: take.seconds, kind: take.kind }).catch(() => null)
    if (!s || !s.ok) { setStage('take'); setMsg(s && !s.ok ? s.error : "We couldn't start the upload. Check your connection and try again."); return }
    const sent = await new Promise<boolean>((resolve) => {
      const x = new XMLHttpRequest()
      xhr.current = x
      x.open('PUT', s.uploadUrl)
      x.setRequestHeader('Content-Type', take.type)
      x.setRequestHeader('x-upsert', 'false')
      x.upload.onprogress = (e) => { if (e.lengthComputable) setProgress(e.loaded / e.total) }
      x.onload = () => resolve(x.status >= 200 && x.status < 300)
      x.onerror = () => resolve(false)
      x.onabort = () => resolve(false)
      x.send(take.blob)
    })
    xhr.current = null
    if (!sent) { setStage('take'); setMsg("The upload didn't finish. Check your connection and press Use this video again."); return }
    const f = await finishVideo(ws, s.id).catch(() => null)
    if (!f || !f.ok) { setStage('take'); setMsg(f && !f.ok ? f.error : "We couldn't confirm the upload. Try again."); return }
    setVideo(f.video); onChange(f.video)
    setTake(null); setStage('idle')
  }

  async function remove() {
    if (!video) return
    setMsg(null)
    const r = await removeVideo(ws, video.id).catch(() => null)
    if (!r || !r.ok) { setMsg(r && !r.ok ? r.error : "We couldn't remove the video. Try again."); return }
    setVideo(null); onChange(null)
  }

  const left = Math.max(0, RECORD_MAX_SECONDS - elapsed)
  return (
    <section className="cmpsec vidsec" aria-labelledby="vid-h">
      <div className="cmphead"><h3 id="vid-h"><Icon name="video" size={16} />Video message</h3><span className="small muted">optional, up to {RECORD_MAX_SECONDS / 60} minutes</span></div>

      {stage === 'idle' && video ? (
        <div className="vidready">
          <VideoPlayer ws={ws} videoId={video.id} label={`Your video for ${clientFirst}`} />
          <p className="small muted vidmeta"><Icon name="checkCircle" size={14} /> Ready to send · {clock(video.duration_s)} · {sizeText(video.size_bytes)}</p>
          <div className="row">
            <button type="button" className="btn small secondary" onClick={() => { void remove() }}><Icon name="x" size={14} /> Remove video</button>
          </div>
        </div>
      ) : null}

      {stage === 'idle' ? (
        <>
          {!video ? <p className="small muted vidhint">Talk {clientFirst} through their week and what to focus on next. They watch it with your reply.</p> : null}
          <div className="vidstart">
            {canRecord ? <button type="button" className="btn small secondary" onClick={() => { void openCamera() }}><Icon name="camera" size={15} /> {video ? 'Record again' : 'Record with camera'}</button> : null}
            {canRecord && canScreen ? <button type="button" className="btn small secondary" onClick={() => { void recordScreen() }}><Icon name="monitor" size={15} /> Record your screen</button> : null}
            <button type="button" className="btn small secondary" onClick={() => fileIn.current?.click()}><Icon name="upload" size={15} /> Choose a video</button>
            <input ref={fileIn} type="file" accept="video/mp4,video/webm" hidden aria-hidden="true" tabIndex={-1}
              onChange={(e) => { void chooseFile(e.target.files?.[0]); e.target.value = '' }} />
          </div>
          {canRecord && canScreen ? (
            <label className="check small vidbubble"><input type="checkbox" checked={bubble} onChange={(e) => setBubble(e.target.checked)} />
              <span>When recording the screen, show my camera in a floating bubble</span></label>
          ) : null}
        </>
      ) : null}

      {stage === 'camera' || (stage === 'recording' && kindRef.current === 'camera') ? (
        <div className="vidlive">
          <video ref={live} className="vidcam" muted playsInline autoPlay aria-label="Camera preview" />
          {stage === 'recording' ? <span className={`vidrec${paused ? ' paused' : ''}`} aria-live="polite"><span className="dot" aria-hidden="true" />{paused ? 'Paused' : 'Recording'} {clock(elapsed)}</span> : null}
        </div>
      ) : null}
      {stage === 'recording' && kindRef.current === 'screen' ? (
        <div className="vidscreen" aria-live="polite">
          <span className={`vidrec${paused ? ' paused' : ''}`}><span className="dot" aria-hidden="true" />{paused ? 'Paused' : 'Recording your screen'} {clock(elapsed)}</span>
          <p className="small muted">Go through {clientFirst}&rsquo;s numbers as you talk. Come back here, or use the browser&rsquo;s Stop sharing, to finish.</p>
        </div>
      ) : null}
      <video ref={bubbleEl} className="vidbubblesrc" muted playsInline aria-hidden="true" />

      {stage === 'camera' ? (
        <div className="row vidctl">
          <button type="button" className="btn small" onClick={startCameraRecording}><span className="recdot" aria-hidden="true" /> Start recording</button>
          <button type="button" className="btn small secondary" onClick={cancel}>Cancel</button>
        </div>
      ) : null}
      {stage === 'recording' ? (
        <div className="row vidctl">
          <button type="button" className="btn small" onClick={stopRecording}><Icon name="check" size={14} /> Stop</button>
          <button type="button" className="btn small secondary" onClick={togglePause}><Icon name="pause" size={14} /> {paused ? 'Resume' : 'Pause'}</button>
          <button type="button" className="btn small secondary" onClick={cancel}>Discard</button>
          <span className="small muted">{clock(left)} left</span>
        </div>
      ) : null}

      {(stage === 'take' || stage === 'uploading') && take ? (
        <div className="vidtake">
          <video className="vidplayer" src={take.url} controls playsInline preload="metadata" aria-label="Your recording" />
          <p className="small muted vidmeta">{clock(take.seconds)} · {sizeText(take.blob.size)}{take.kind === 'upload' ? ' · chosen file' : ''}</p>
          {stage === 'uploading' ? (
            <div className="vidprog" role="progressbar" aria-label="Uploading video" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
              <span style={{ width: `${Math.round(progress * 100)}%` }} />
              <em className="small">Uploading {Math.round(progress * 100)}%</em>
            </div>
          ) : (
            <div className="row vidctl">
              <button type="button" className="btn small" onClick={() => { void upload() }}><Icon name="upload" size={14} /> Use this video</button>
              <button type="button" className="btn small secondary" onClick={() => { setTake(null); setStage('idle') }}>Discard</button>
            </div>
          )}
        </div>
      ) : null}

      {msg ? <p className="small formerr" role="alert">{msg}</p> : null}
    </section>
  )
}
