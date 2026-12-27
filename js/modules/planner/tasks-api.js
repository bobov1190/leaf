// planner/tasks-api.js — task operations for AI agents (in-app agent and the MCP server).
const day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const str = d => ({ type: 'string', description: d });
const tool = (name, description, props = {}, required = []) =>
    ({ name, description, inputSchema: { type: 'object', properties: props, required } });

export const TASK_TOOLS = [
    tool('list_tasks', 'List open tasks and upcoming events from the Planner.'),
    tool('add_task', 'Add a task to the Planner.', { task: str('Task text'), due: str('YYYY-MM-DD, default today'), high: { type: 'boolean' } }, ['task']),
    tool('complete_task', 'Mark a task done. Get the id from list_tasks.', { id: str('Task id') }, ['id']),
    tool('update_task', 'Change text, date or priority of a task.', { id: str('Task id'), task: str('New text'), due: str('YYYY-MM-DD'), high: { type: 'boolean' } }, ['id']),
];

export function runTaskTool(store, name, a = {}) {
    if (a.due && !/^\d{4}-\d{2}-\d{2}$/.test(a.due)) return { error: 'due must be YYYY-MM-DD' };
    if (name === 'list_tasks') return {
        today: day(),
        tasks: store.list('todos').filter(t => !t.done).map(({ id, task, due, high }) => ({ id, task, due, high })),
        events: store.list('events').filter(e => String(e.date).slice(0, 10) >= day()).map(({ title, date }) => ({ title, date })),
    };
    if (name === 'all_tasks') return { tasks: store.list('todos').slice(-40).map(({ task, due, done }) => ({ task, due, done: !!done })) };
    if (name === 'add_task') {
        if (!a.task?.trim()) return { error: 'task is empty' };
        const t = store.add('todos', { task: a.task.trim(), due: a.due || day(), high: !!a.high, done: false });
        return { message: `Added: ${t.task} (${t.due})`, id: t.id };
    }
    const t = store.find('todos', a.id);
    if (!t) return { error: 'No task with this id' };
    if (name === 'delete_task') {
        store.remove('todos', t.id);
        return { message: `Deleted: ${t.task}` };
    }
    if (name === 'complete_task') {
        store.update('todos', t.id, { done: true, doneAt: new Date().toISOString() });
        return { message: `Done: ${t.task}` };
    }
    const patch = {};
    for (const k of ['task', 'due', 'high']) if (a[k] !== undefined && a[k] !== '') patch[k] = a[k];
    store.update('todos', t.id, patch);
    return { message: `Updated: ${patch.task || t.task}` };
}
