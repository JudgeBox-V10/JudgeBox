const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createLeaderboardRepository } = require('../src/repositories/leaderboard.repository');

test('PostgreSQL dense rankings, privacy, eligibility and live updates', {
  skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL for PostgreSQL integration',
}, async () => {
  const { Client } = require('pg');
  const client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(`CREATE TEMP TABLE users (id text PRIMARY KEY, name text, role text, email text, demo_role text);
      CREATE TEMP TABLE submissions (user_id text, problem_id text, status text, verdict text, source_code text);
      INSERT INTO users (id,name,role,email) VALUES ('a','Alice','student','private'),('b','Bob','student','private'),
        ('c','Carol','student','private'),('d','Dan','student','private'),('e','Eve','student','private'),
        ('i','Instructor','instructor','private');
      INSERT INTO submissions(user_id,problem_id,status,verdict) VALUES
        ('a','p1','COMPLETED','AC'),('a','p1','COMPLETED','AC'),('a','p2','COMPLETED','WA'),
        ('b','p1','COMPLETED','AC'),('b','p2','COMPLETED','WA'),
        ('c','p1','COMPLETED','AC'),('c','p2','COMPLETED','WA'),
        ('d','p1','FAILED','IE'),('d','p2','QUEUED',NULL),('i','p1','COMPLETED','AC')`);
    await client.query("INSERT INTO users VALUES ('g','Guest','student','private','student'); INSERT INTO submissions VALUES ('g','p1','COMPLETED','AC',NULL)");
    const repo = createLeaderboardRepository(client);
    const first = await repo.list(2, 0, 'a');
    assert.equal(first.total, 3);
    assert.deepEqual(first.entries.map(x => [x.name, x.rank]), [['Alice',1],['Bob',2]]);
    const second = await repo.list(2, 2, 'a');
    assert.equal(first.entries[0].isCurrent, true);
    assert.equal(first.entries[1].isCurrent, false);
    assert.equal(second.entries[0].solved, 1);
    assert.equal(second.entries[0].accepted, 1);
    assert.equal(second.entries[0].rank, 2);
    assert.deepEqual(await repo.getStudent('d'), { name: 'Dan', rank: null, solved: 0, accepted: 0, attempts: 0, acceptanceRate: 0 });
    assert.equal(await repo.getStudent('i'), null);
    assert.equal(await repo.getStudent('g'), null);
    assert.deepEqual(await repo.list(2, 99, 'a'), { total: 3, entries: [] });
    assert.deepEqual(Object.keys(first.entries[0]).sort(), ['acceptanceRate','accepted','attempts','name','rank','solved','isCurrent'].sort());
    await client.query("INSERT INTO users (id,name,role,email) VALUES ('f','Finn','student','private'); INSERT INTO submissions VALUES ('f','p1','COMPLETED','AC',NULL),('f','p1','COMPLETED','AC',NULL),('f','p2','COMPLETED','WA',NULL),('f','p2','COMPLETED','WA',NULL)");
    assert.equal((await repo.getStudent('f')).rank, 3, 'fewer attempts wins an equal-rate tie');
    await client.query("INSERT INTO submissions VALUES ('d','p2','COMPLETED','AC',NULL),('d','p3','COMPLETED','AC',NULL)");
    assert.equal((await repo.getStudent('d')).rank, 1);
  } finally { await client.query('ROLLBACK').catch(() => {}); await client.end(); }
});
