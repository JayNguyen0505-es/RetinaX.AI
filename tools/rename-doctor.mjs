// VAR_DIR=/path/to/var node tools/rename-doctor.mjs --email demo@example.org --name "Dr. An Nguyen" [--apply]
import { DatabaseSync, backup } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { realpathSync } from 'node:fs';

const {values} = parseArgs({options: {
  email: {type:'string'}, name: {type:'string'}, apply: {type:'boolean'},
}});
const email = values.email?.trim(), name = values.name?.trim();
if (!email || !name) throw Error('Provide --email and --name. Add --apply to write.');
const path = realpathSync(resolve(process.env.VAR_DIR || './data', 'data', 'retinax.db'));
console.log(path, values.apply ? 'APPLY' : 'Dry run');
const db = new DatabaseSync(path, {readOnly: !values.apply});
try {
  const rows = db.prepare('SELECT DoctorID, Email, FullName FROM doctors WHERE Email = ? COLLATE NOCASE').all(email);
  if (rows.length !== 1) throw Error('Expected exactly one matching doctor.');
  const doctor = rows[0];
  console.log(doctor.Email, doctor.FullName, '→', name);
  if (values.apply && doctor.FullName !== name) {
    const destination = path + '.bak-' + new Date().toISOString().replace(/[:.]/g, '-');
    await backup(db, destination);
    console.log('Backup', destination);
    const result = db.prepare('UPDATE doctors SET FullName = ? WHERE DoctorID = ? AND Email = ? AND FullName IS ?')
      .run(name, doctor.DoctorID, doctor.Email, doctor.FullName);
    if (result.changes !== 1) throw Error('Doctor changed. Check the account and retry.');
  }
} finally {
  db.close();
}
