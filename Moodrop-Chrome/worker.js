// SPDX-License-Identifier: GPL-3.0-only
// The action grants activeTab for this page. Pin data lives only in the panel.
chrome.action.onClicked.addListener(async tab => {
  await chrome.sidePanel.open({ windowId: tab.windowId });
  // A newly created panel queries the active tab on startup. An existing one
  // needs to know when the user invokes the action on another board.
  try {
    await chrome.runtime.sendMessage({ type: 'open-board', windowId: tab.windowId, tabId: tab.id });
  } catch { /* The panel is still starting. */ }
});
