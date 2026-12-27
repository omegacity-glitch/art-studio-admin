-- Initial schema: one studio. Dates are ISO calendar dates, money is whole TWD.
CREATE TABLE app_meta (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL DEFAULT 0);
INSERT INTO app_meta(id,revision) VALUES (1,0);
CREATE TABLE mutation_guard (expected INTEGER NOT NULL);
CREATE TRIGGER mutation_guard_check BEFORE INSERT ON mutation_guard
WHEN NEW.expected <> (SELECT revision FROM app_meta WHERE id=1)
BEGIN SELECT RAISE(ABORT,'REVISION_CONFLICT'); END;
CREATE TRIGGER mutation_guard_advance AFTER INSERT ON mutation_guard
BEGIN UPDATE app_meta SET revision=revision+1 WHERE id=1; DELETE FROM mutation_guard; END;

CREATE TABLE operators (email TEXT PRIMARY KEY COLLATE NOCASE, role TEXT NOT NULL CHECK(role IN ('admin','staff','teacher')), teacher TEXT, enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)));
CREATE TABLE audit_logs (id TEXT PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, requestId TEXT NOT NULL, requestHash TEXT, created TEXT NOT NULL, revision INTEGER NOT NULL, UNIQUE(actor,requestId));
CREATE TABLE lookups (kind TEXT NOT NULL CHECK(kind IN ('classes','courses','teachers')), name TEXT NOT NULL, position INTEGER NOT NULL, PRIMARY KEY(kind,name));
INSERT INTO lookups VALUES
 ('classes','成人班',0),('classes','高三班',1),('classes','高二班',2),('classes','高一班',3),('classes','國三班',4),('classes','國二班',5),('classes','國一班',6),('classes','小六班',7),('classes','兒童班',8),
 ('courses','水彩',0),('courses','素描',1),('courses','創意表現',2),('courses','油畫',3),('courses','動漫',4);

CREATE TABLE students (id TEXT PRIMARY KEY, name TEXT NOT NULL, class TEXT NOT NULL, "join" TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('在籍','暫停','離班')), phone TEXT NOT NULL DEFAULT '', contact TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '');
CREATE TABLE student_courses (studentId TEXT NOT NULL REFERENCES students(id), course TEXT NOT NULL, PRIMARY KEY(studentId,course));
CREATE TABLE plans (id TEXT PRIMARY KEY,name TEXT NOT NULL,total INTEGER NOT NULL CHECK(total>0),days INTEGER NOT NULL CHECK(days>0),price INTEGER NOT NULL CHECK(price>=0),budget INTEGER CHECK(budget>=0),active INTEGER NOT NULL CHECK(active IN (0,1)));
INSERT INTO plans VALUES ('p1','單堂',1,30,1200,NULL,1),('p8','8 堂',8,70,9120,NULL,1),('p10','10 堂',10,100,10800,NULL,1),('p12','12 堂',12,120,12240,NULL,1);
CREATE TABLE purchases (id TEXT PRIMARY KEY,studentId TEXT NOT NULL REFERENCES students(id),name TEXT NOT NULL,total INTEGER NOT NULL CHECK(total>0),days INTEGER NOT NULL CHECK(days>0),price INTEGER NOT NULL CHECK(price>=0),budget INTEGER NOT NULL CHECK(budget>=0 AND budget<=price),date TEXT NOT NULL,created INTEGER NOT NULL,status TEXT NOT NULL CHECK(status IN ('queued','active','completed','expired')),start TEXT,expiry TEXT,"end" TEXT);
CREATE UNIQUE INDEX one_active_purchase ON purchases(studentId) WHERE status='active';
CREATE INDEX purchases_student ON purchases(studentId,created);
CREATE TABLE payments (id TEXT PRIMARY KEY,purchaseId TEXT NOT NULL REFERENCES purchases(id),date TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),note TEXT NOT NULL DEFAULT '');
CREATE TABLE attendance (id TEXT PRIMARY KEY,studentId TEXT NOT NULL REFERENCES students(id),purchaseId TEXT REFERENCES purchases(id),date TEXT NOT NULL,time TEXT NOT NULL,course TEXT NOT NULL,teacher TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('present','leave')),duration INTEGER NOT NULL CHECK(duration=150),signature TEXT,note TEXT NOT NULL DEFAULT '',actor TEXT NOT NULL,UNIQUE(studentId,date,time),CHECK((status='present' AND purchaseId IS NOT NULL AND signature IS NOT NULL) OR (status='leave' AND purchaseId IS NULL AND signature IS NULL)));
CREATE INDEX attendance_purchase ON attendance(purchaseId);
CREATE TABLE materials(id TEXT PRIMARY KEY,name TEXT NOT NULL,category TEXT NOT NULL,unit TEXT NOT NULL,price INTEGER NOT NULL CHECK(price>=0),cost INTEGER NOT NULL CHECK(cost>=0),min INTEGER NOT NULL CHECK(min>=0),active INTEGER NOT NULL CHECK(active IN (0,1)));
CREATE TABLE issues(id TEXT PRIMARY KEY,studentId TEXT NOT NULL REFERENCES students(id),purchaseId TEXT NOT NULL REFERENCES purchases(id),date TEXT NOT NULL,signature TEXT NOT NULL,actor TEXT NOT NULL);
CREATE TABLE issue_items(id TEXT PRIMARY KEY,issueId TEXT NOT NULL REFERENCES issues(id),materialId TEXT NOT NULL REFERENCES materials(id),name TEXT NOT NULL,unit TEXT NOT NULL,qty INTEGER NOT NULL CHECK(qty>0),price INTEGER NOT NULL CHECK(price>=0));
CREATE TABLE stock(id TEXT PRIMARY KEY,materialId TEXT NOT NULL REFERENCES materials(id),date TEXT NOT NULL,delta INTEGER NOT NULL CHECK(delta<>0),type TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',ref TEXT REFERENCES issues(id));
CREATE INDEX stock_material ON stock(materialId);
CREATE TABLE settlements(id TEXT PRIMARY KEY,purchaseId TEXT NOT NULL UNIQUE REFERENCES purchases(id),studentId TEXT NOT NULL REFERENCES students(id),budget INTEGER NOT NULL,spent INTEGER NOT NULL,diff INTEGER NOT NULL,date TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',CHECK(diff=budget-spent));
CREATE INDEX audit_recent ON audit_logs(created);
