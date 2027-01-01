// Auth-only starter pack. Each problem has a real sample and hidden tests;
// no solution source or evaluator output is fabricated in the frontend.
const STARTER_PROBLEMS = [
  { key: 'sum-two', title: 'Sum of Two Numbers', description: 'Read two integers a and b and print their sum.', input: 'Two space-separated integers a and b.', output: 'Print one integer: a + b.', constraints: '-1000000000 <= a, b <= 1000000000.', cases: [['2 3\n','5\n'],['10 20\n','30\n'],['-7 3\n','-4\n'],['0 0\n','0\n'],['1000000000 1000000000\n','2000000000\n']] },
  { key: 'even-count', title: 'Count Even Numbers', description: 'Given a list of integers, count how many are even (including zero and negative even integers).', input: 'First line: n. Second line: n space-separated integers.', output: 'Print the number of even integers.', constraints: '1 <= n <= 1000; -1000000 <= each integer <= 1000000.', cases: [['5\n1 2 3 4 6\n','3\n'],['4\n1 3 5 7\n','0\n'],['4\n-2 0 -3 8\n','3\n'],['1\n2\n','1\n'],['6\n2 4 6 8 10 12\n','6\n']] },
  { key: 'maximum', title: 'Find the Maximum', description: 'Find the largest integer in a list.', input: 'First line: n. Second line: n space-separated integers.', output: 'Print the largest integer.', constraints: '1 <= n <= 1000; -1000000 <= each integer <= 1000000.', cases: [['5\n3 9 2 1 7\n','9\n'],['4\n-8 -3 -10 -6\n','-3\n'],['1\n0\n','0\n'],['3\n5 5 5\n','5\n']] },
  { key: 'array-sum', title: 'Sum of an Array', description: 'Calculate the sum of every integer in the given list.', input: 'First line: n. Second line: n space-separated integers.', output: 'Print the sum of the list.', constraints: '1 <= n <= 1000; -1000000 <= each integer <= 1000000.', cases: [['4\n1 2 3 4\n','10\n'],['3\n-5 -2 3\n','-4\n'],['1\n0\n','0\n'],['5\n1000000 1000000 -1000000 0 1000000\n','2000000\n']] },
  { key: 'vowels', title: 'Count Vowels', description: 'Count the English vowels a, e, i, o and u in the given word, ignoring letter case.', input: 'One non-empty word containing English letters only.', output: 'Print the number of vowels.', constraints: '1 <= word length <= 1000. Treat uppercase and lowercase letters equally.', cases: [['Hello\n','2\n'],['AEIOU\n','5\n'],['rhythm\n','0\n'],['banana\n','3\n'],['a\n','1\n']] },
  { key: 'even-odd', title: 'Even or Odd', description: 'Determine whether the given integer is even or odd.', input: 'One integer n.', output: 'Print EVEN if n is divisible by 2; otherwise print ODD (uppercase).', constraints: '-1000000000 <= n <= 1000000000.', cases: [['8\n','EVEN\n'],['0\n','EVEN\n'],['-3\n','ODD\n'],['-12\n','EVEN\n'],['999999999\n','ODD\n']] },
];

// Caller supplies a transaction. Stable, account-specific slugs make retries
// safe. Never overwrite an instructor's edits, archived problems or test cases.
async function insertStarterProblems(client, ownerId) {
  let added = 0;
  for (const task of STARTER_PROBLEMS) {
    const slug = `starter-${task.key}-${ownerId}`;
    const { rows } = await client.query(
      `INSERT INTO problems (slug,title,description,difficulty,input_specification,output_specification,
        problem_constraints,time_limit_ms,memory_limit_bytes,creator_id,status)
       VALUES ($1,$2,$3,'Easy',$4,$5,$6,1000,67108864,$7,'PUBLISHED')
       ON CONFLICT (slug) DO NOTHING RETURNING id`,
      [slug, task.title, task.description, task.input, task.output, task.constraints, ownerId]);
    if (!rows[0]) continue;
    for (const [index, [input, output]] of task.cases.entries()) {
      await client.query(
        'INSERT INTO test_cases (problem_id,input,expected_output,position,is_hidden) VALUES ($1,$2,$3,$4,$5)',
        [rows[0].id, input, output, index + 1, index > 0]);
    }
    added++;
  }
  return { added, total: STARTER_PROBLEMS.length };
}

async function loadStarterProblems(pool, ownerId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await insertStarterProblems(client, ownerId);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
}
module.exports = { STARTER_PROBLEMS, insertStarterProblems, loadStarterProblems };
