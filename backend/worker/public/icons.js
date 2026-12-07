// Shared SVG icon registry for the desktop and mobile webmail interfaces.
export const ICON_NAMES = ["arrow-left","calendar-clock","check","chevron-down","circle-exclamation-point","clock","ellipsis-vertical","ellipsis","external-link","file-pen-line","flag","inbox","mail","menu","paperclip","plus","refresh-cw","reply-all","reply","send","star","tag","trash","triangle-exclamation-point","upload"];
export function icon(name, extra = "", label = "") {
  if (name === "important") {
    const aria = label ? ' role="img" aria-label="' + String(label).replace(/&/g,"&amp;").replace(/"/g,"&quot;") + '"' : ' aria-hidden="true"';
    return '<span class="ui-icon ui-important ' + extra + '"' + aria + '><svg viewBox="0 0 28 24" xmlns="http://www.w3.org/2000/svg"><path d="M2 4H17L26 12L17 20H2L11 12L2 4Z" fill="currentColor"/></svg></span>';
  }
  if (!ICON_NAMES.includes(name)) throw new Error("Unknown HPSA Mail icon: " + name);
  const aria = label ? ' role="img" aria-label="' + String(label).replace(/&/g,"&amp;").replace(/"/g,"&quot;") + '"' : ' aria-hidden="true"';
  return '<span class="ui-icon ' + extra + '" style="--icon:url(/icons/' + name + '.svg)"' + aria + '></span>';
}
