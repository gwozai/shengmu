// Each controller owns one tab. A window keeps running when focus returns
// to the video and provides a user gesture for Chrome's translation packs.
chrome.action.onClicked.addListener(async tab => {
  const url = chrome.runtime.getURL('panel.html') + '?tab=' + tab.id;
  const [existing] = await chrome.tabs.query({url: url.split('?')[0] + '*'}).then(tabs =>
    tabs.filter(t => t.url === url));
  if (existing) {
    await chrome.windows.update(existing.windowId, {state:'normal', focused:true});
    return;
  }
  await chrome.windows.create({url, type:'popup', width:406, height:693, focused:true});
});
