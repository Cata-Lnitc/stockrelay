CREATE TABLE IF NOT EXISTS migrations(version int PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS teams(
 id text PRIMARY KEY, name text NOT NULL, config jsonb NOT NULL, rev integer NOT NULL DEFAULT 1,
 counter integer NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS config_history(
 team text REFERENCES teams, rev int, created timestamptz DEFAULT now(),actor text NOT NULL, config jsonb NOT NULL,
 PRIMARY KEY(team,rev));
CREATE TABLE IF NOT EXISTS staff(
 team text REFERENCES teams, id text, name text NOT NULL, phone text NOT NULL,
 role text NOT NULL, active boolean NOT NULL DEFAULT true, verified boolean NOT NULL DEFAULT false,
 owner boolean NOT NULL DEFAULT false, sandbox boolean NOT NULL DEFAULT false, created timestamptz DEFAULT now(),
 PRIMARY KEY(team,id), UNIQUE(team,phone));
CREATE UNIQUE INDEX IF NOT EXISTS sole_owner ON staff(team) WHERE owner;
CREATE TABLE IF NOT EXISTS credentials(
 team text, staff_id text, digest text NOT NULL, expires timestamptz NOT NULL, failures integer NOT NULL DEFAULT 0,issued timestamptz DEFAULT now(),
 PRIMARY KEY(team,staff_id), FOREIGN KEY(team,staff_id) REFERENCES staff ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS sessions(
 token text PRIMARY KEY, team text, staff_id text, expires timestamptz NOT NULL,
 FOREIGN KEY(team,staff_id) REFERENCES staff ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS members(
 team text REFERENCES teams, id text, code text NOT NULL, name text NOT NULL, phone text NOT NULL DEFAULT '',
 joined date, owners text[] NOT NULL DEFAULT '{}', profile jsonb NOT NULL DEFAULT '{}', consent jsonb NOT NULL DEFAULT '{}',
 paused boolean NOT NULL DEFAULT false, last_contact date, cutoff timestamptz,
 archived boolean NOT NULL DEFAULT false, rev int NOT NULL DEFAULT 1, created timestamptz DEFAULT now(),updated timestamptz DEFAULT now(),
 PRIMARY KEY(team,id), UNIQUE(team,code));
CREATE INDEX IF NOT EXISTS lookup_phone ON members(team,phone);
CREATE TABLE IF NOT EXISTS positions(
 team text, member text, sku text, qty integer NOT NULL CHECK(qty>=0), home_days integer CHECK(home_days>=0),
 observed date, delivered date, updated timestamptz DEFAULT now(),
 PRIMARY KEY(team,member,sku), FOREIGN KEY(team,member) REFERENCES members ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS bills(
 team text, id text, member text NOT NULL, number text NOT NULL, ticket text NOT NULL DEFAULT '', actor text NOT NULL,
 day date NOT NULL, created timestamptz DEFAULT clock_timestamp(), kind text NOT NULL, label text NOT NULL,
 mode text NOT NULL,
 source text, reverse_of text, reason text NOT NULL DEFAULT '', data jsonb NOT NULL DEFAULT '{}',
 config_rev int NOT NULL,PRIMARY KEY(team,id),UNIQUE(team,number),
 FOREIGN KEY(team,member) REFERENCES members, FOREIGN KEY(team,actor) REFERENCES staff,
 FOREIGN KEY(team,source) REFERENCES bills, FOREIGN KEY(team,reverse_of) REFERENCES bills,UNIQUE(team,reverse_of));
CREATE UNIQUE INDEX IF NOT EXISTS unique_ticket ON bills(team,ticket) WHERE ticket<>'';
CREATE INDEX IF NOT EXISTS by_day ON bills(team,day);
CREATE INDEX IF NOT EXISTS by_member ON bills(team,member,created);
CREATE TABLE IF NOT EXISTS movements(
 team text, bill text, line smallint, sku text, label text NOT NULL, unit text NOT NULL,
 delta int NOT NULL, before_qty int NOT NULL, after_qty int NOT NULL, delivered int NOT NULL DEFAULT 0,
 actual_sku text NOT NULL, actual_name text NOT NULL, actual_unit text NOT NULL,
 purchased int NOT NULL DEFAULT 0, previous_delivery date, previous_days integer, previous_observed date, detail jsonb NOT NULL,
 PRIMARY KEY(team,bill,line), FOREIGN KEY(team,bill) REFERENCES bills, CHECK(after_qty>=0 AND before_qty+delta=after_qty));
CREATE INDEX IF NOT EXISTS moves_items ON movements(team,sku);
CREATE TABLE IF NOT EXISTS receipts(
 team text REFERENCES teams, actor text, key text, fingerprint text NOT NULL, response jsonb NOT NULL,
 created timestamptz DEFAULT now(),PRIMARY KEY(team,actor,key));
CREATE TABLE IF NOT EXISTS appointments(
 team text, id text, member text, day date NOT NULL, owner_id text, event text NOT NULL,channel text NOT NULL,
 instructions text NOT NULL, state text NOT NULL, member_rev int NOT NULL, config_rev int NOT NULL,
 reasons jsonb NOT NULL, actor text NOT NULL, updated timestamptz DEFAULT now(),
 PRIMARY KEY(team,id),UNIQUE(team,member,day),
 FOREIGN KEY(team,member) REFERENCES members, FOREIGN KEY(team,owner_id) REFERENCES staff);
CREATE TABLE IF NOT EXISTS notices(
 team text, day date, created timestamptz DEFAULT now(),seen timestamptz, PRIMARY KEY(team,day));
CREATE TABLE IF NOT EXISTS audit(
 seq bigserial PRIMARY KEY, team text NOT NULL, actor text NOT NULL, action text NOT NULL, target text NOT NULL DEFAULT '',
 data jsonb NOT NULL DEFAULT '{}',created timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX IF NOT EXISTS by_audit ON audit(team,seq DESC);
CREATE INDEX IF NOT EXISTS by_source ON bills(team,source);
CREATE INDEX IF NOT EXISTS by_team_day ON appointments(team,day);
CREATE TABLE IF NOT EXISTS imports(
 team text, digest text, actor text, counts jsonb NOT NULL, created timestamptz DEFAULT now(),PRIMARY KEY(team,digest));
INSERT INTO migrations(version) VALUES(1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS reminder_grants(
 team text NOT NULL, actor text NOT NULL, day date NOT NULL, template text NOT NULL, wxid text,
 status text NOT NULL, created timestamptz DEFAULT now(), PRIMARY KEY(team,actor,day),
 FOREIGN KEY(team,actor) REFERENCES staff ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS sms_limit(
 team text NOT NULL, actor text NOT NULL, day date NOT NULL, last_sent timestamptz DEFAULT now(), sent int DEFAULT 1,
 PRIMARY KEY(team,actor), FOREIGN KEY(team,actor) REFERENCES staff ON DELETE CASCADE);
INSERT INTO migrations(version) VALUES(2) ON CONFLICT DO NOTHING;

CREATE INDEX IF NOT EXISTS actual_cross ON movements(team,bill,actual_sku) WHERE delivered>0 AND actual_sku<>sku;
CREATE OR REPLACE VIEW actual_cross_delivery AS
 SELECT b.team,b.member,l.actual_sku AS sku,MAX(b.day) AS last_delivery,max(b.created) AS last_posted
 FROM bills b JOIN movements l ON l.team=b.team AND l.bill=b.id
 WHERE b.reverse_of IS NULL AND l.delivered>0 AND l.actual_sku<>l.sku
  AND NOT EXISTS(SELECT 1 FROM bills x WHERE x.team=b.team AND x.reverse_of=b.id)
 GROUP BY b.team,b.member,l.actual_sku;
CREATE OR REPLACE VIEW current_positions AS
 SELECT p.team,p.member,p.sku,p.qty,
  CASE WHEN a.last_delivery>p.observed OR (a.last_delivery=p.observed AND a.last_posted>p.updated) THEN NULL ELSE p.home_days END AS home_days,
  CASE WHEN a.last_delivery>p.observed OR (a.last_delivery=p.observed AND a.last_posted>p.updated) THEN NULL ELSE p.observed END AS observed,
  GREATEST(p.delivered,a.last_delivery) AS delivered,p.updated
 FROM positions p LEFT JOIN actual_cross_delivery a ON p.team=a.team AND p.member=a.member AND p.sku=a.sku;
INSERT INTO migrations(version) VALUES(4) ON CONFLICT DO NOTHING;

-- Full access is provisioned against stable staff identities. Display names never grant privileges.
ALTER TABLE teams ADD COLUMN IF NOT EXISTS personal boolean NOT NULL DEFAULT false;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS administrator boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS sole_administrator ON staff(team) WHERE administrator;
CREATE INDEX IF NOT EXISTS my_appointments ON appointments(team,owner_id,day);
INSERT INTO migrations(version) VALUES(5) ON CONFLICT DO NOTHING;

-- The former single owner keeps past read receipts. Each new account reads independently.
CREATE TABLE IF NOT EXISTS notice_reads (
  team text, day date, actor text, seen timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(team,day,actor),
  FOREIGN KEY(team,day) REFERENCES notices ON DELETE CASCADE,
  FOREIGN KEY(team,actor) REFERENCES staff ON DELETE CASCADE
);
INSERT INTO notice_reads(team,day,actor,seen)
 SELECT n.team,n.day,s.id,n.seen FROM notices n JOIN staff s ON s.team=n.team AND s.owner
 WHERE n.seen IS NOT NULL AND NOT EXISTS(SELECT FROM migrations WHERE version=6)
 ON CONFLICT DO NOTHING;
INSERT INTO migrations(version) VALUES(6) ON CONFLICT DO NOTHING;


-- Areas have their own revision. Renaming an area does not invalidate an invitation.
ALTER TABLE teams ADD COLUMN IF NOT EXISTS areas jsonb;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS area_rev integer NOT NULL DEFAULT 1;
ALTER TABLE members ADD COLUMN IF NOT EXISTS area_id text NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS member_area ON members(team,area_id) WHERE NOT archived;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS attendance text NOT NULL DEFAULT '';
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS visit_rev integer NOT NULL DEFAULT 0;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS follow_owner text;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS follow_note text NOT NULL DEFAULT '';
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS verified_by text;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS verified_at timestamptz;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS finished_at timestamptz;
CREATE INDEX IF NOT EXISTS team_visits ON appointments(team,attendance,follow_owner,day);
CREATE TABLE IF NOT EXISTS deliveries(
 team text, id text, member text NOT NULL, creator text NOT NULL, owner_id text NOT NULL,
 day date NOT NULL, slot text NOT NULL, lines jsonb NOT NULL, instructions text NOT NULL,
 state text NOT NULL, rev integer NOT NULL DEFAULT 1, outcome text NOT NULL DEFAULT '',
 actual jsonb NOT NULL DEFAULT '[]', bill text, parent text,
 owner_valid boolean NOT NULL DEFAULT true, creator_valid boolean NOT NULL DEFAULT true,
 created timestamptz NOT NULL DEFAULT clock_timestamp(), updated timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(team,id), UNIQUE(team,bill), UNIQUE(team,parent),
 FOREIGN KEY(team,member) REFERENCES members, FOREIGN KEY(team,creator) REFERENCES staff,
 FOREIGN KEY(team,owner_id) REFERENCES staff, FOREIGN KEY(team,bill) REFERENCES bills, FOREIGN KEY(team,parent) REFERENCES deliveries);
CREATE INDEX IF NOT EXISTS delivery_due ON deliveries(team,owner_id,state,day);
CREATE INDEX IF NOT EXISTS delivery_issued ON deliveries(team,creator,day);
CREATE INDEX IF NOT EXISTS delivery_member ON deliveries(team,member);
CREATE INDEX IF NOT EXISTS delivery_changes ON deliveries(team,updated DESC);
CREATE INDEX IF NOT EXISTS visit_changes ON appointments(team,updated DESC);
CREATE INDEX IF NOT EXISTS profile_changes ON members(team,updated DESC);
CREATE TABLE IF NOT EXISTS task_alerts(
 seq bigserial PRIMARY KEY, team text NOT NULL, recipient text NOT NULL, kind text NOT NULL, target text NOT NULL,
 day date NOT NULL, created timestamptz NOT NULL DEFAULT clock_timestamp(), seen timestamptz, retired timestamptz,
 wx_status text NOT NULL, attempted timestamptz, FOREIGN KEY(team,recipient) REFERENCES staff);
CREATE INDEX IF NOT EXISTS task_inbox ON task_alerts(team,recipient,seq DESC) WHERE retired IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS one_alert ON task_alerts(team,kind,target) WHERE retired IS NULL;
CREATE TABLE IF NOT EXISTS task_grants(
 team text, recipient text, template text NOT NULL, wxid text NOT NULL, created timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(team,recipient), FOREIGN KEY(team,recipient) REFERENCES staff ON DELETE CASCADE);
INSERT INTO migrations(version) VALUES(7) ON CONFLICT DO NOTHING;

-- Keep optional goods on the delivery. They never create a catalog SKU or a stock movement.
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS extras jsonb NOT NULL DEFAULT '[]';
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS actual_extras jsonb NOT NULL DEFAULT '[]';
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS completed_day date;
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS completed_at timestamptz;
UPDATE deliveries d SET completed_at=b.created,completed_day=b.day FROM bills b
WHERE d.team=b.team AND d.bill=b.id AND d.completed_at IS NULL AND NOT EXISTS(SELECT FROM migrations WHERE version=10);
CREATE INDEX IF NOT EXISTS delivery_completed ON deliveries(team,completed_day) WHERE completed_day IS NOT NULL;
CREATE INDEX IF NOT EXISTS delivery_history ON deliveries(team,member,completed_at DESC,id DESC) WHERE completed_at IS NOT NULL;
INSERT INTO migrations(version) VALUES(9) ON CONFLICT DO NOTHING;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS quick_goods jsonb;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS goods_rev integer NOT NULL DEFAULT 1;
INSERT INTO migrations(version) VALUES(10) ON CONFLICT DO NOTHING;

-- The same net quantity drives both original-document returns and repeat-purchase filters.
CREATE OR REPLACE VIEW current_purchases AS
 SELECT b.team,b.member,b.id,b.number,b.day,b.created,l.sku,l.label,l.unit,
   l.purchased+coalesce((
     SELECT sum(m.purchased) FROM bills r
     JOIN movements m ON m.team=r.team AND m.bill=r.id AND m.sku=l.sku
     WHERE r.team=b.team AND r.source=b.id AND r.mode='return'
   ),0) AS qty
 FROM bills b JOIN movements l ON b.team=l.team AND l.bill=b.id
 WHERE b.mode='sale' AND b.reverse_of IS NULL AND l.purchased>0
   AND NOT EXISTS (SELECT 1 FROM bills revoked WHERE revoked.team=b.team AND revoked.reverse_of=b.id);
