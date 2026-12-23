import { Archivo } from 'next/font/google'

// Archivo is the website's headline face only; the app itself stays on Inter.
export const display = Archivo({ subsets: ['latin'], axes: ['wdth'], variable: '--font-display', display: 'swap' })
