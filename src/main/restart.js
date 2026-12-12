export function requestApplicationRestart(app, scheduleExit = (callback) => setTimeout(callback, 150)) {
  app.relaunch();
  scheduleExit(() => app.quit());
  return { restarting: true };
}
