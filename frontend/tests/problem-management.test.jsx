import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProblemManagement from '../src/components/ProblemManagement.jsx';

const { list, get, create, update, changeStatus } = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), changeStatus: vi.fn() }));
vi.mock('../src/api/problems.js', () => ({ problemsApi: { list, get, create, update, changeStatus } }));

const id = '11111111-1111-4111-8111-111111111111';
const fixture = {
  id, slug: 'addition-1', title: 'Addition', description: 'Add two numbers.', difficulty: 'Easy',
  inputSpecification: 'Two integers.', outputSpecification: 'Their sum.', constraints: '32-bit signed integers.',
  timeLimitMs: 1000, memoryLimitBytes: 32 * 1024 * 1024, status: 'DRAFT', createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z', sample: { input: '2 3\n', output: '5\n' },
};

describe('instructor problem dashboard and editor', () => {
  beforeEach(() => {
    list.mockReset().mockResolvedValue({ problems: [fixture] });
    get.mockReset().mockResolvedValue({ problem: fixture });
    create.mockReset().mockResolvedValue({ problem: { ...fixture, status: 'DRAFT' } });
    update.mockReset().mockResolvedValue({ problem: fixture });
    changeStatus.mockReset().mockResolvedValue({ problem: { ...fixture, status: 'PUBLISHED' } });
    vi.stubGlobal('confirm', vi.fn(() => true));
  });

  it('renders management rows, status/difficulty filters, and create/edit/view actions', async () => {
    render(<ProblemManagement role="instructor" />);
    expect(await screen.findByRole('heading', { name: 'Programming problems' })).toBeTruthy();
    expect(screen.getByText('Addition')).toBeTruthy();
    expect(screen.getByLabelText('Status')).toBeTruthy();
    expect(screen.getByLabelText('Difficulty')).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'DRAFT');
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ management: true, status: 'DRAFT', difficulty: '' }, expect.anything()));
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(await screen.findByRole('heading', { name: 'Edit programming problem' })).toBeTruthy();
  });

  it('shows an empty state when no problems match', async () => {
    list.mockResolvedValueOnce({ problems: [] });
    render(<ProblemManagement role="instructor" />);
    expect(await screen.findByText(/no problems match/i)).toBeTruthy();
  });

  it('shows a retryable API error', async () => {
    list.mockRejectedValueOnce(new Error('Backend unavailable'));
    render(<ProblemManagement role="instructor" />);
    expect((await screen.findByRole('alert')).textContent).toContain('Backend unavailable');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Addition')).toBeTruthy();
  });

  it('validates title, saves a draft and prevents duplicate create requests', async () => {
    const user = userEvent.setup();
    render(<ProblemManagement role="instructor" />);
    await screen.findByText('Addition');
    await user.click(screen.getByRole('button', { name: /create problem/i }));
    const title = screen.getByLabelText(/problem title/i);
    await user.clear(title);
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/enter a problem title/i);
    await user.type(title, 'Two sums');
    const saveDraft = screen.getByRole('button', { name: 'Save draft' });
    fireEvent.click(saveDraft);
    fireEvent.click(saveDraft);
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ title: 'Two sums', difficulty: 'Easy', timeLimitMs: 5000, memoryLimitBytes: 134217728 }));
    expect(await screen.findByText(/draft saved/i)).toBeTruthy();
  });

  it('shows server-side create failures', async () => {
    create.mockRejectedValueOnce(new Error('A problem with conflicting data already exists.'));
    const user = userEvent.setup();
    render(<ProblemManagement role="instructor" />);
    await screen.findByText('Addition');
    await user.click(screen.getByRole('button', { name: /create problem/i }));
    await user.type(screen.getByLabelText(/problem title/i), 'Duplicate');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    expect((await screen.findByRole('alert')).textContent).toContain('conflicting data');
  });

  it('loads and saves existing values while updating the sample in place through PATCH', async () => {
    const user = userEvent.setup();
    render(<ProblemManagement role="instructor" />);
    await screen.findByText('Addition');
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const description = await screen.findByLabelText('Description');
    expect(description.value).toBe(fixture.description);
    await user.clear(description);
    await user.type(description, 'Add the supplied integers.');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(id, expect.objectContaining({
      title: fixture.title, description: 'Add the supplied integers.', inputSpecification: fixture.inputSpecification,
      sampleInput: fixture.sample.input, sampleOutput: fixture.sample.output,
    })));
  });

  it('confirms publish and reports a server readiness failure without discarding the draft', async () => {
    const user = userEvent.setup();
    changeStatus.mockRejectedValueOnce(new Error('Complete: hidden evaluation test case (US-03).'));
    render(<ProblemManagement role="instructor" />);
    await screen.findByText('Addition');
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await screen.findByLabelText('Description');
    await user.click(screen.getByRole('button', { name: 'Save and publish' }));
    expect(window.confirm).toHaveBeenCalled();
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect((await screen.findByRole('alert')).textContent).toMatch(/hidden evaluation test case/i);
    expect(changeStatus).toHaveBeenCalledWith(fixture.id, 'PUBLISHED');
  });

  it('confirms archive, explains history retention and archives without deleting the row', async () => {
    const user = userEvent.setup();
    changeStatus.mockResolvedValueOnce({ problem: { ...fixture, status: 'ARCHIVED' } });
    render(<ProblemManagement role="instructor" />);
    await screen.findByText('Addition');
    await user.click(screen.getByRole('button', { name: 'Archive' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/submissions will be preserved/i));
    await waitFor(() => expect(changeStatus).toHaveBeenCalledWith(id, 'ARCHIVED'));
  });

  it('allows a published problem to return to draft after confirmation', async () => {
    const user = userEvent.setup();
    list.mockResolvedValueOnce({ problems: [{ ...fixture, status: 'PUBLISHED' }] });
    get.mockResolvedValueOnce({ problem: { ...fixture, status: 'PUBLISHED' } });
    changeStatus.mockResolvedValueOnce({ problem: { ...fixture, status: 'DRAFT' } });
    render(<ProblemManagement role="instructor" />);
    await screen.findByText('Addition');
    await user.click(screen.getByRole('button', { name: 'View' }));
    await user.click(await screen.findByRole('button', { name: 'Return to draft' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/return .* to draft/i));
    await waitFor(() => expect(changeStatus).toHaveBeenCalledWith(id, 'DRAFT'));
    expect(await screen.findByText(/returned to draft/i)).toBeTruthy();
  });
});

describe('student problem visibility', () => {
  beforeEach(() => {
    list.mockReset().mockResolvedValue({ problems: [{ ...fixture, status: 'PUBLISHED' }] });
    get.mockReset().mockResolvedValue({ problem: { ...fixture, status: 'PUBLISHED' } });
  });

  it('shows published content without instructor controls or management filters', async () => {
    render(<ProblemManagement role="student" />);
    await screen.findByRole('heading', { name: 'Published problems' });
    expect(screen.getByText('Addition')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /create problem/i })).toBeNull();
    expect(screen.queryByLabelText('Status')).toBeNull();
    expect(list).toHaveBeenCalledWith({}, expect.anything());
    await userEvent.click(screen.getByRole('button', { name: 'View problem' }));
    expect(await screen.findByText('Public sample')).toBeTruthy();
    expect(get).toHaveBeenCalledWith(id, expect.objectContaining({ management: false }));
  });
});
