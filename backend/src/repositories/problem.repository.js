const { randomUUID } = require('node:crypto');

const PROBLEM_COLUMNS = `p.id, p.slug, p.title, p.description, p.difficulty,
  p.input_specification, p.output_specification, p.problem_constraints,
  p.time_limit_ms, p.memory_limit_bytes, p.creator_id, p.status,
  p.created_at, p.updated_at`;

function mapProblem(row) {
  if (!row) return null;
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    difficulty: row.difficulty,
    inputSpecification: row.input_specification,
    outputSpecification: row.output_specification,
    constraints: row.problem_constraints,
    timeLimitMs: Number(row.time_limit_ms),
    memoryLimitBytes: Number(row.memory_limit_bytes),
    createdBy: row.creator_id,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    sample: row.sample_input === null || row.sample_input === undefined
      ? null
      : { input: row.sample_input, output: row.sample_output },
  };
}

function slugBase(title) {
  return title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'problem';
}

function createProblemRepository(pool) {
  async function getRow(queryable, id, { creatorId, publishedOnly = false, lock = false, demoOnly = false } = {}) {
    const values = [id];
    const conditions = ['p.id = $1'];
    if (creatorId) { values.push(creatorId); conditions.push(`p.creator_id = $${values.length}`); }
    if (publishedOnly) {
      conditions.push("p.status = 'PUBLISHED'");
      conditions.push(`${demoOnly ? "" : "NOT "}EXISTS (SELECT 1 FROM users owner WHERE owner.id=p.creator_id AND owner.demo_role='instructor')`);
    }
    const { rows } = await queryable.query(`
      SELECT ${PROBLEM_COLUMNS}, sample.input AS sample_input, sample.expected_output AS sample_output
      FROM problems p
      LEFT JOIN test_cases sample ON sample.problem_id = p.id AND sample.position = 1 AND sample.is_hidden = FALSE
      WHERE ${conditions.join(' AND ')}
      ${lock ? 'FOR UPDATE OF p' : ''}
    `, values);
    return rows[0] || null;
  }

  async function writeSample(client, problemId, input, output) {
    const { rows } = await client.query(
      'SELECT id, is_hidden FROM test_cases WHERE problem_id = $1 AND position = 1 FOR UPDATE', [problemId]);
    if (rows[0]?.is_hidden) {
      const error = new Error('Position 1 is reserved for the public sample test case.');
      error.code = 'SAMPLE_POSITION_CONFLICT';
      throw error;
    }
    if (rows[0]) {
      await client.query('UPDATE test_cases SET input = $2, expected_output = $3, is_hidden = FALSE WHERE id = $1',
        [rows[0].id, input, output]);
    } else {
      await client.query('INSERT INTO test_cases (problem_id, input, expected_output, position, is_hidden) VALUES ($1, $2, $3, 1, FALSE)',
        [problemId, input, output]);
    }
  }

  return {
    async create(data, creatorId) {
      const client = await pool.connect();
      const id = randomUUID();
      const slug = `${slugBase(data.title)}-${id.slice(0, 8)}`;
      try {
        await client.query('BEGIN');
        await client.query(`INSERT INTO problems
          (id, slug, title, description, difficulty, input_specification, output_specification, problem_constraints,
           time_limit_ms, memory_limit_bytes, creator_id, status)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'DRAFT')`,
        [id, slug, data.title, data.description, data.difficulty, data.inputSpecification,
          data.outputSpecification, data.constraints, data.timeLimitMs, data.memoryLimitBytes, creatorId]);
        if (data.sampleInput !== undefined) await writeSample(client, id, data.sampleInput, data.sampleOutput);
        const row = await getRow(client, id, { creatorId });
        await client.query('COMMIT');
        return mapProblem(row);
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { client.release(); }
    },

    async list({ creatorId, publishedOnly = false, status, difficulty, demoOnly = false }) {
      const values = [];
      const conditions = [];
      if (creatorId) { values.push(creatorId); conditions.push(`p.creator_id = $${values.length}`); }
      if (publishedOnly) {
        conditions.push("p.status = 'PUBLISHED'");
        conditions.push(`${demoOnly ? "" : "NOT "}EXISTS (SELECT 1 FROM users owner WHERE owner.id=p.creator_id AND owner.demo_role='instructor')`);
      }
      if (status) { values.push(status); conditions.push(`p.status = $${values.length}`); }
      if (difficulty) { values.push(difficulty); conditions.push(`p.difficulty = $${values.length}`); }
      const { rows } = await pool.query(`
        SELECT ${PROBLEM_COLUMNS}, sample.input AS sample_input, sample.expected_output AS sample_output
        FROM problems p
        LEFT JOIN test_cases sample ON sample.problem_id = p.id AND sample.position = 1 AND sample.is_hidden = FALSE
        ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
        ORDER BY p.updated_at DESC, p.id DESC
      `, values);
      return rows.map(mapProblem);
    },

    async get(id, options) { return mapProblem(await getRow(pool, id, options)); },

    async update(id, creatorId, data) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const current = await getRow(client, id, { creatorId, lock: true });
        if (!current) { await client.query('ROLLBACK'); return null; }
        if (current.status === 'ARCHIVED') {
          const error = new Error('Archived problems cannot be edited.');
          error.code = 'ARCHIVED_PROBLEM';
          throw error;
        }
        const columnMap = {
          title: 'title', description: 'description', difficulty: 'difficulty',
          inputSpecification: 'input_specification', outputSpecification: 'output_specification',
          constraints: 'problem_constraints', timeLimitMs: 'time_limit_ms', memoryLimitBytes: 'memory_limit_bytes',
        };
        const values = [id, creatorId];
        const assignments = [];
        for (const [key, column] of Object.entries(columnMap)) {
          if (data[key] !== undefined) {
            values.push(data[key]);
            assignments.push(`${column} = $${values.length}`);
          }
        }
        if (current.status === 'PUBLISHED') {
          const nextTitle = data.title ?? current.title;
          const nextDescription = data.description ?? current.description;
          if (!nextTitle.trim() || !nextDescription.trim()) {
            const error = new Error('Published problems must keep a title and description.');
            error.code = 'INCOMPLETE_PUBLISHED_PROBLEM';
            throw error;
          }
        }
        if (assignments.length) await client.query(`UPDATE problems SET ${assignments.join(', ')} WHERE id = $1 AND creator_id = $2`, values);
        if (data.sampleInput !== undefined) {
          await writeSample(client, id, data.sampleInput, data.sampleOutput);
          if (!assignments.length) await client.query('UPDATE problems SET updated_at = now() WHERE id = $1 AND creator_id = $2', [id, creatorId]);
        }
        const updated = await getRow(client, id, { creatorId });
        await client.query('COMMIT');
        return mapProblem(updated);
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { client.release(); }
    },

    async changeStatus(id, creatorId, status) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const current = await getRow(client, id, { creatorId, lock: true });
        if (!current) { await client.query('ROLLBACK'); return { problem: null }; }
        if (current.status === 'ARCHIVED') {
          const error = new Error('Archived problems cannot change status.');
          error.code = 'ARCHIVED_PROBLEM';
          throw error;
        }
        if (status === 'PUBLISHED') {
          const { rows: readinessCases } = await client.query(`SELECT position, is_hidden FROM test_cases
            WHERE problem_id = $1 AND (position = 1 OR is_hidden = TRUE) FOR SHARE`, [id]);
          const ready = {
            has_sample: readinessCases.some((item) => item.position === 1 && !item.is_hidden),
            has_evaluation: readinessCases.some((item) => item.is_hidden),
          };
          const missing = [];
          if (!current.title.trim()) missing.push('title');
          if (!current.description.trim()) missing.push('description');
          if (!current.input_specification.trim()) missing.push('inputSpecification');
          if (!current.output_specification.trim()) missing.push('outputSpecification');
          if (!current.problem_constraints.trim()) missing.push('constraints');
          if (!ready.has_sample) missing.push('sample test case');
          if (!ready.has_evaluation) missing.push('hidden evaluation test case (US-03)');
          if (missing.length) {
            const error = new Error(`Problem is not ready to publish. Complete: ${missing.join(', ')}.`);
            error.code = 'PUBLISH_NOT_READY';
            error.missing = missing;
            throw error;
          }
        }
        await client.query('UPDATE problems SET status = $3 WHERE id = $1 AND creator_id = $2', [id, creatorId, status]);
        const updated = await getRow(client, id, { creatorId });
        await client.query('COMMIT');
        return { problem: mapProblem(updated) };
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { client.release(); }
    },
  };
}

module.exports = { createProblemRepository, mapProblem, slugBase };
