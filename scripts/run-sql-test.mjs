// 사용법: node scripts/run-sql-test.mjs <sql 파일>. .env.local 의 DATABASE_URL 로 접속한다.
import { readFileSync } from 'node:fs';
import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config({ path: '.env.local', quiet: true });
const file = process.argv[2];
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL 이 .env.local 에 없습니다');
  process.exit(1);
}
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  await client.query(readFileSync(file, 'utf8'));
  console.log('RLS tests PASSED');
} catch (e) {
  await client.query('rollback').catch(() => {});
  console.error('RLS tests FAILED:', e.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
