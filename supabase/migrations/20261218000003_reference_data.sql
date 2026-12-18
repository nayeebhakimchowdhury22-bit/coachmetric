-- Reference data for the pilot. Not customer or demo data.

insert into public.plans (code, name, monthly_price_pence, client_places, assistant_seats, enabled) values
  ('starter', 'Starter', 1900, 10, 0, false),
  ('professional', 'Professional', 3900, 30, 0, true),
  ('business', 'Business', 7900, 100, 0, false);

insert into public.metric_definitions (key, label, unit, min_value, max_value, step, sensitive) values
  ('weight', 'Body weight', 'kg', 30, 300, 0.1, true),
  ('steps', 'Steps', 'steps', 0, 100000, 1, false),
  ('sleep_hours', 'Sleep', 'h', 0, 16, 0.5, false),
  ('energy', 'Energy', '1–5', 1, 5, 1, false),
  ('hunger', 'Hunger', '1–5', 1, 5, 1, false);

with q as (insert into public.questionnaires (version) values (1) returning id),
qs as (
  insert into public.questionnaire_questions (questionnaire_id, key, position, prompt)
  select q.id, v.key, v.pos, v.prompt from q, (values
    ('nutrition', 1, 'How closely did you follow your nutrition plan?'),
    ('sessions', 2, 'Training sessions completed'),
    ('energy', 3, 'Energy this week'),
    ('sleep', 4, 'Sleep quality'),
    ('stress', 5, 'Stress'),
    ('win', 6, 'Biggest win'),
    ('challenge', 7, 'Biggest challenge'),
    ('change', 8, 'Anything you want to change?')
  ) as v (key, pos, prompt)
  returning questionnaire_id, key
)
insert into public.questionnaire_options (questionnaire_id, question_key, key, position, label)
select qs.questionnaire_id, qs.key, o.key, o.pos, o.label
from qs join (values
  ('nutrition', 'under_50', 1, 'Under 50%'), ('nutrition', '50_70', 2, '50–70%'), ('nutrition', '70_90', 3, '70–90%'), ('nutrition', '90_plus', 4, '90%+'),
  ('sessions', '0', 1, '0'), ('sessions', '1', 2, '1'), ('sessions', '2', 3, '2'), ('sessions', '3', 4, '3'), ('sessions', '4_plus', 5, '4+'),
  ('energy', '1', 1, '1'), ('energy', '2', 2, '2'), ('energy', '3', 3, '3'), ('energy', '4', 4, '4'), ('energy', '5', 5, '5'),
  ('sleep', 'poor', 1, 'Poor'), ('sleep', 'fair', 2, 'Fair'), ('sleep', 'good', 3, 'Good'), ('sleep', 'great', 4, 'Great'),
  ('stress', 'low', 1, 'Low'), ('stress', 'moderate', 2, 'Moderate'), ('stress', 'high', 3, 'High'),
  ('win', 'steps', 1, 'Hit my steps'), ('win', 'meals', 2, 'Stuck to my meals'), ('win', 'pb', 3, 'Gym PB'), ('win', 'sleep', 4, 'Slept better'), ('win', 'consistent', 5, 'Stayed consistent'), ('win', 'stronger', 6, 'Felt stronger'),
  ('challenge', 'time', 1, 'Time'), ('challenge', 'cravings', 2, 'Cravings'), ('challenge', 'social', 3, 'Social events'), ('challenge', 'motivation', 4, 'Motivation'), ('challenge', 'niggle', 5, 'Niggle or injury'), ('challenge', 'travel', 6, 'Travel'), ('challenge', 'none', 7, 'Nothing major'),
  ('change', 'none', 1, 'All good'), ('change', 'food', 2, 'Food targets'), ('change', 'days', 3, 'Training days'), ('change', 'swap', 4, 'Swap an exercise'), ('change', 'call', 5, 'Book a call')
) as o (q, key, pos, label) on o.q = qs.key;

insert into public.feedback_templates (grp, body) values
  ('encourage', 'Great consistency this week. Keep it rolling.'),
  ('encourage', 'That PB was well earned. Strong work.'),
  ('encourage', 'Nice job getting your sleep back on track.'),
  ('encourage', 'Tough week, and you still showed up. That counts.'),
  ('adjust', 'Let''s add 1,000 steps a day this week.'),
  ('adjust', 'Food targets stay the same. The trend is moving the way we want.'),
  ('adjust', 'I''ve swapped an exercise in your programme. Check your next session.'),
  ('adjust', 'Add 2.5 kg to your main lifts if all sets felt solid.'),
  ('support', 'Busy week? Aim for 3 solid days rather than a perfect 7.'),
  ('support', 'Let''s book a 15-minute call to talk this through.'),
  ('support', 'Ease off the painful movement and tell me how it feels.'),
  ('support', 'Plan one go-to meal for social events this week.');

insert into public.exercises (name, muscle_group, equipment) values
  ('Bench press', 'chest', 'barbell'), ('Incline DB press', 'chest', 'dumbbell'), ('Push-up', 'chest', 'bodyweight'), ('Cable fly', 'chest', 'cable'),
  ('Barbell row', 'back', 'barbell'), ('DB row', 'back', 'dumbbell'), ('Lat pulldown', 'back', 'cable'), ('Pull-up', 'back', 'bodyweight'), ('Seated cable row', 'back', 'cable'),
  ('Overhead press', 'shoulders', 'barbell'), ('DB shoulder press', 'shoulders', 'dumbbell'), ('Lateral raise', 'shoulders', 'dumbbell'), ('Face pull', 'shoulders', 'cable'),
  ('Bicep curl', 'arms', 'dumbbell'), ('Triceps pushdown', 'arms', 'cable'), ('Hammer curl', 'arms', 'dumbbell'),
  ('Back squat', 'legs', 'barbell'), ('Front squat', 'legs', 'barbell'), ('Goblet squat', 'legs', 'kettlebell'), ('Leg press', 'legs', 'machine'),
  ('Romanian deadlift', 'legs', 'barbell'), ('Deadlift', 'legs', 'barbell'), ('Hip thrust', 'legs', 'barbell'), ('Walking lunge', 'legs', 'dumbbell'),
  ('Split squat', 'legs', 'dumbbell'), ('Leg curl', 'legs', 'machine'), ('Calf raise', 'legs', 'machine'),
  ('Plank', 'core', 'bodyweight'), ('Cable crunch', 'core', 'cable'), ('Dead bug', 'core', 'bodyweight'),
  ('Rowing machine', 'cardio', 'machine'), ('Bike', 'cardio', 'machine'),
  ('Hip flexor stretch', 'mobility', 'bodyweight'), ('Thoracic rotation', 'mobility', 'bodyweight');
