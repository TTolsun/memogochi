function openMemo(tab, entry) {
  if (!tab?.id) return;
  return chrome.tabs.create({
    url: chrome.runtime.getURL('index.html?entry=' + entry + '&sourceTab=' + tab.id),
    windowId: tab.windowId, index: tab.index + 1, openerTabId: tab.id
  });
}

chrome.action.onClicked.addListener(tab => openMemo(tab, 'toolbar'));
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'quick-memo') return;
  const source = tab ?? (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  await openMemo(source, 'quick');
});
