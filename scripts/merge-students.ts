/**
 * Merge two records of the same child into one, keeping all their homework
 * and attendance.
 *
 *   npm run merge:students -- --keep <id> --drop <id>            # preview only
 *   npm run merge:students -- --keep <id> --drop <id> --apply    # merge
 *   npm run merge:students -- --undo backups/<file>.json --apply # put both back
 *
 * --leave-out <email>: a parent to leave off, when the two records together
 * have more than the two the app allows. Repeat it for more than one.
 *
 * Only for pairs a teacher has confirmed are one child. Every merge first
 * saves both records to backups/ (gitignored: it holds children's data).
 *
 * Uses production unless FIRESTORE_EMULATOR_HOST is set, and says which.
 */
import { config } from 'dotenv';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { fromJson, mergeStudents, MergeError, planMerge, toJson, undoMerge } from './lib/merge-students';

const { values: args } = parseArgs({
  options: {
    keep: { type: 'string' },
    drop: { type: 'string' },
    undo: { type: 'string' },
    'leave-out': { type: 'string', multiple: true },
    apply: { type: 'boolean', default: false },
  },
});

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
config({ path: '.env.local', quiet: true });
config({ path: '.env', quiet: true });

if (emulator) {
  initializeApp({ projectId: 'demo-ilmtrack' });
} else {
  const keyPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
  if (!keyPath) {
    console.error('FIREBASE_SERVICE_ACCOUNT_PATH is not set. See .env.example.');
    process.exit(1);
  }
  initializeApp({
    credential: cert(JSON.parse(readFileSync(keyPath, 'utf8'))),
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
}

async function main() {
  const db = getFirestore();
  console.log(emulator ? `Demo data (${emulator})` : 'PRODUCTION');

  if (args.undo) {
    const backup = fromJson(readFileSync(args.undo, 'utf8'));
    console.log(`Undo the merge of ${backup.dropId} into ${backup.keepId}, saved ${backup.savedAt}`);
    if (!args.apply) return console.log('Nothing changed. Add --apply to undo it.');
    await undoMerge(db, backup);
    return console.log('Both records are back.');
  }

  if (!args.keep || !args.drop) throw new MergeError('Give --keep and --drop, or --undo.');
  const input = { keepId: args.keep, dropId: args.drop, leaveOut: args['leave-out'] };
  const plan = await planMerge(db, input);
  console.log(`Keep:    ${plan.keepName} (${args.keep})`);
  console.log(`Merge:   ${plan.dropName} (${args.drop})`);
  console.log(`Moves:   ${plan.homework} homework, ${plan.attendance} attendance`);
  console.log(`Classes: ${plan.classes.map((c) => c.name + (plan.joins.includes(c.id) ? ' (joins)' : '')).join(', ')}`);
  console.log(`Parents: ${plan.parents.map((p) => `${p.firstName} ${p.lastName} <${p.email}>${p.userId ? '' : ' (not signed up)'}`).join(', ')}`);
  if (plan.problems.length > 0) throw new MergeError(plan.problems.join('\n'));
  if (!args.apply) return console.log('Nothing changed. Add --apply to merge.');

  await mergeStudents(db, input, (backup) => {
    mkdirSync('backups', { recursive: true });
    const file = `backups/merge-${backup.savedAt.replace(/[:.]/g, '-')}-${args.drop}.json`;
    // Never over an earlier one: after an interrupted run, the first is the one that undoes it.
    writeFileSync(file, toJson(backup), { flag: 'wx', mode: 0o600 });
    console.log(`Backup:  ${file}`);
  });
  console.log('Merged.');
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error instanceof MergeError ? `Not merged: ${error.message}` : error);
    process.exit(1);
  }
);
