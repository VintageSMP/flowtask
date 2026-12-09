export function greetingFor(now: Date, name: string): string {
  const h = now.getHours();
  const part = h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  const first = name.trim().split(/\s+/)[0];
  return first ? `${part}, ${first}` : part;
}

/** Short motivational line that reflects the actual state of the day. */
export function dayMessage(done: number, total: number, overdue: number): string {
  if (total === 0) return 'Nothing planned yet. Add a task or let the planner build your day.';
  if (done === total) return 'All done for today. Enjoy the rest of your day!';
  if (overdue > 0) return `${overdue} overdue ${overdue === 1 ? 'task needs' : 'tasks need'} attention.`;
  const left = total - done;
  return done === 0 ? `${left} ${left === 1 ? 'task' : 'tasks'} to go. You've got this.` : `${left} left. Keep the momentum.`;
}
