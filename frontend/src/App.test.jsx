import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { api } from './api';

vi.mock('./api', () => ({
  api: {
    info: vi.fn(),
    list: vi.fn(),
    create: vi.fn(),
    setDone: vi.fn(),
    remove: vi.fn(),
  },
}));

beforeEach(() => {
  vi.resetAllMocks();
  api.info.mockResolvedValue({ environment: 'local', version: 'dev-build' });
});

describe('App', () => {
  it('shows an empty state when there are no tasks', async () => {
    api.list.mockResolvedValue([]);
    render(<App />);
    expect(await screen.findByText(/no tasks yet/i)).toBeInTheDocument();
  });

  it('lists tasks from the API and counts the ones left', async () => {
    api.list.mockResolvedValue([
      { id: '1', title: 'Write tests', done: true },
      { id: '2', title: 'Ship it', done: false },
    ]);
    render(<App />);
    expect(await screen.findByText('Write tests')).toBeInTheDocument();
    expect(screen.getByText('1 of 2 left')).toBeInTheDocument();
  });

  it('adds a task and clears the input', async () => {
    api.list.mockResolvedValue([]);
    api.create.mockResolvedValue({ id: '3', title: 'New thing', done: false });
    render(<App />);
    await screen.findByText(/no tasks yet/i);

    const user = userEvent.setup();
    const input = screen.getByLabelText('New task');
    await user.type(input, '  New thing  ');
    await user.click(screen.getByRole('button', { name: 'Add' }));

    expect(api.create).toHaveBeenCalledWith('New thing');
    expect(await screen.findByText('New thing')).toBeInTheDocument();
    expect(input).toHaveValue('');
  });

  it('marks a task as done', async () => {
    api.list.mockResolvedValue([{ id: '1', title: 'Water plants', done: false }]);
    api.setDone.mockResolvedValue({ id: '1', title: 'Water plants', done: true });
    render(<App />);
    const checkbox = await screen.findByRole('checkbox');

    const user = userEvent.setup();
    await user.click(checkbox);

    expect(api.setDone).toHaveBeenCalledWith('1', true);
    await waitFor(() => expect(screen.getByRole('checkbox')).toBeChecked());
  });

  it('deletes a task', async () => {
    api.list.mockResolvedValue([{ id: '1', title: 'Old task', done: false }]);
    api.remove.mockResolvedValue(null);
    render(<App />);
    const item = (await screen.findByText('Old task')).closest('li');

    const user = userEvent.setup();
    await user.click(within(item).getByRole('button', { name: /delete old task/i }));

    expect(api.remove).toHaveBeenCalledWith('1');
    await waitFor(() => expect(screen.queryByText('Old task')).not.toBeInTheDocument());
  });

  it('shows which environment and version is running', async () => {
    api.info.mockResolvedValue({ environment: 'prod', version: '0123456789abcdef' });
    api.list.mockResolvedValue([]);
    render(<App />);
    expect(await screen.findByText('prod · 0123456')).toBeInTheDocument();
  });

  it('shows an error when the API cannot be reached', async () => {
    api.list.mockRejectedValue(new Error('Failed to fetch'));
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to fetch');
  });
});