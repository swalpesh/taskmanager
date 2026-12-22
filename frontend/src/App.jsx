import { useEffect, useState } from 'react';
import { api } from './api';

export default function App() {
  const [tasks, setTasks] = useState([]);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [info, setInfo] = useState(null);

  useEffect(() => {
    // The badge is nice to have: if it fails, the app still works.
    api.info().then(setInfo).catch(() => setInfo(null));
  }, []);

  useEffect(() => {
    api
      .list()
      .then(setTasks)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  async function handleAdd(event) {
    event.preventDefault();
    const clean = title.trim();
    if (!clean) return;
    try {
      const task = await api.create(clean);
      setTasks((current) => [...current, task]);
      setTitle('');
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleToggle(task) {
    try {
      const updated = await api.setDone(task.id, !task.done);
      setTasks((current) => current.map((t) => (t.id === task.id ? updated : t)));
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete(id) {
    try {
      await api.remove(id);
      setTasks((current) => current.filter((t) => t.id !== id));
    } catch (err) {
      setError(err.message);
    }
  }

  const remaining = tasks.filter((t) => !t.done).length;

  return (
    <main className="container">
      <header className="header">
        <h1>Task Manager</h1>
        {info && (
          <span className={`badge badge-${info.environment}`} title="Environment and version">
            {info.environment} · {info.version.slice(0, 7)}
          </span>
        )}
      </header>

      <form onSubmit={handleAdd} className="add-form">
        <input
          aria-label="New task"
          placeholder="What needs doing?"
          value={title}
          maxLength={200}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button type="submit">Add</button>
      </form>

      {error && <p role="alert" className="error">{error}</p>}

      {loading ? (
        <p>Loading…</p>
      ) : tasks.length === 0 ? (
        <p className="muted">No tasks yet. Add one above.</p>
      ) : (
        <>
          <p className="muted">{remaining} of {tasks.length} left</p>
          <ul className="task-list">
            {tasks.map((task) => (
              <li key={task.id} className={task.done ? 'done' : ''}>
                <label>
                  <input type="checkbox" checked={task.done} onChange={() => handleToggle(task)} />
                  <span>{task.title}</span>
                </label>
                <button
                  type="button"
                  className="delete"
                  aria-label={`Delete ${task.title}`}
                  onClick={() => handleDelete(task.id)}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}