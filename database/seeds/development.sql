INSERT INTO problems (slug, title, description)
VALUES ('addition', 'Addition', 'Read two integers and print their sum.')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO test_cases (problem_id, input, expected_output, position, is_hidden)
SELECT id, E'4 6\n', E'10\n', 1, false FROM problems WHERE slug = 'addition'
ON CONFLICT (problem_id, position) DO NOTHING;
