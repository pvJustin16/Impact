-- Ten questions about the sample data, from easy to harder.
-- Run them with:  sqlite3 impact.db < sql/practice.sql
-- (or open impact.db in the free app "DB Browser for SQLite")

-- 1. Who are the organisations?  (SELECT, ORDER BY)
SELECT name, area, cause
FROM organisations
ORDER BY name;

-- 2. Which activities were longer than 4 hours?  (WHERE)
SELECT title, hours
FROM activities
WHERE hours > 4;

-- 3. How many hours are confirmed in total?  (SUM)
SELECT SUM(hours) AS total_hours
FROM activities
WHERE status = 'confirmed';

-- 4. How many activities have each status?  (COUNT, GROUP BY)
SELECT status, COUNT(*) AS how_many
FROM activities
GROUP BY status;

-- 5. Who did what?  (JOIN)
SELECT people.name, activities.title, activities.hours
FROM activities
JOIN people ON people.id = activities.person_id
ORDER BY activities.done_on DESC;

-- 6. How many confirmed hours did each organisation receive?  (JOIN and GROUP BY)
SELECT o.name, SUM(a.hours) AS hours
FROM organisations o
JOIN activities a ON a.org_id = o.id
WHERE a.status = 'confirmed'
GROUP BY o.id
ORDER BY hours DESC;

-- 7. Who gave more than 10 hours?  (HAVING filters groups, WHERE filters rows)
SELECT p.name, SUM(a.hours) AS hours
FROM people p
JOIN activities a ON a.person_id = p.id
WHERE a.status = 'confirmed'
GROUP BY p.id
HAVING SUM(a.hours) > 10
ORDER BY hours DESC;

-- 8. Who is registered but never logged an hour there?  (LEFT JOIN finds what is missing)
SELECT p.name, o.name AS organisation
FROM memberships m
JOIN people p ON p.id = m.person_id
JOIN organisations o ON o.id = m.org_id
LEFT JOIN activities a ON a.person_id = m.person_id AND a.org_id = m.org_id
WHERE m.status = 'active' AND a.id IS NULL;

-- 9. Who volunteered on or before the day they were registered, so without insurance?
SELECT p.name, a.done_on, r.day AS registered_on
FROM activities a
JOIN people p ON p.id = a.person_id
JOIN memberships m ON m.person_id = a.person_id AND m.org_id = a.org_id
JOIN register_entries r ON r.membership_id = m.id AND r.action = 'registered'
WHERE a.done_on <= r.day;

-- 10. The top volunteer in each organisation.  (WITH and a window function)
WITH totals AS (
  SELECT org_id, person_id, SUM(hours) AS hours
  FROM activities
  WHERE status = 'confirmed'
  GROUP BY org_id, person_id
),
ranked AS (
  SELECT *, RANK() OVER (PARTITION BY org_id ORDER BY hours DESC) AS place
  FROM totals
)
SELECT o.name AS organisation, p.name AS volunteer, ranked.hours
FROM ranked
JOIN organisations o ON o.id = ranked.org_id
JOIN people p ON p.id = ranked.person_id
WHERE place = 1
ORDER BY o.name;
