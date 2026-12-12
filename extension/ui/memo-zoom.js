const ZOOM_PERCENT = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200];

async function zoomControls() {
  if (globalThis.memogochiNative) return globalThis.memogochiNative;
  const tabs = globalThis.chrome?.tabs;
  const tab = await tabs?.getCurrent();
  if (tab?.id == null) return;
  return {
    getZoom: () => tabs.getZoom(tab.id),
    setZoom: factor => tabs.setZoom(tab.id, factor)
  };
}

export async function bindMemoZoom(workspace) {
  const controls = await zoomControls();
  if (!controls) return;

  // Serialize wheel ticks so rapid scrolling reads the preceding zoom change.
  let pending = Promise.resolve();
  function changeZoom(direction) {
    pending = pending.then(async () => {
      if (!direction) return controls.setZoom(1);
      const current = Math.round(await controls.getZoom() * 100);
      const next = direction > 0
        ? ZOOM_PERCENT.find(value => value > current)
        : ZOOM_PERCENT.findLast(value => value < current);
      if (next !== undefined) await controls.setZoom(next / 100);
    }).catch(error => console.warn(error));
  }

  // The header or a margin can move under the pointer as the layout reflows.
  document.addEventListener('wheel', event => {
    if (workspace.hidden || !event.ctrlKey || !event.deltaY || event.defaultPrevented || !event.cancelable) return;
    event.preventDefault();
    changeZoom(-Math.sign(event.deltaY));
  }, { passive: false });

  document.addEventListener('keydown', event => {
    if (!event.ctrlKey || event.altKey || event.shiftKey || event.key !== '0' || event.isComposing) return;
    event.preventDefault();
    changeZoom(0);
  });
}
