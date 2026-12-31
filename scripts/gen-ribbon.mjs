/**
 * Regenerates the CHEHTA-PSA_APP ribbon in manifest.xml: groups, buttons, per-button icons,
 * task-pane URLs and strings. Icons come from scripts/gen-icons.mjs (public/assets/icons/,
 * copied to dist/assets/icons/ by Vite). All URLs share one hosting base.
 *
 *   node scripts/gen-icons.mjs && node scripts/gen-ribbon.mjs
 */
import fs from 'fs';

const BASE = 'https://chehta-bonduni.github.io/CHEHTA-PSA_APP';
const VERSION = '0.2.0.0'; // bump whenever icons change so Office invalidates its icon cache

/** [groupId, label, groupIcon, [[commandId, label, icon], …]] — labels and order are fixed. */
const groups = [
  ['Inputs', 'Model Inputs', 'distribution', [['defineDistribution', 'Distribution', 'distribution'], ['defineOutput', 'Output', 'output'], ['defineCorrelation', 'Correlation', 'correlation'], ['defineSimtable', 'Simtable', 'simtable'], ['defineScenarios', 'Scenarios', 'scenarios']]],
  ['Run', 'Run PSA', 'simulate', [['openSettings', 'Settings', 'settings'], ['runPreflight', 'Pre-Flight Check', 'preflight'], ['runSimulate', 'Simulate', 'simulate']]],
  ['Value', 'Value & Results', 'dashboard', [['openResults', 'Results Dashboard', 'dashboard'], ['openCEPlane', 'CE Plane', 'ceplane'], ['openCEAC', 'CEAC / CEAF', 'ceac'], ['openEVPI', 'EVPI / EVPPI', 'evpi'], ['openTornado', 'Tornado', 'tornado']]],
  ['Export', 'Validation & Export', 'exportSheet', [['exportToSheet', 'Export to Sheet', 'exportSheet'], ['exportRBundle', 'R Validation Bundle', 'rBundle']]],
  ['Learn', 'Learn', 'briggs', [['openBriggs', 'Briggs Examples', 'briggs'], ['openAbout', 'About / Docs', 'about']]],
];
const pane = new Set(['defineDistribution', 'defineOutput', 'defineSimtable', 'defineScenarios', 'openSettings', 'runPreflight', 'runSimulate', 'openBriggs', 'openAbout']);
const VIEW = { defineDistribution: 'distribution', defineOutput: 'output', defineSimtable: 'simtable', defineScenarios: 'scenarios', openSettings: 'settings', runPreflight: 'preflight', runSimulate: 'simulate', openBriggs: 'examples', openAbout: 'about' };
const SIZES = [16, 32, 80];

const esc = (s) => s.replace(/&/g, '&amp;');
const resid = (owner, size) => `Icon.${owner}.${size}`;
const icon = (owner) => `<Icon>${SIZES.map((z) => `<bt:Image size="${z}" resid="${resid(owner, z)}"/>`).join('')}</Icon>`;

let g = '', ss = '', ls = '', urls = '', imgs = '';
const image = (owner, file) => { for (const z of SIZES) imgs += `        <bt:Image id="${resid(owner, z)}" DefaultValue="${BASE}/assets/icons/${file}-${z}.png"/>\n`; };

for (const [id, lab, gIcon, btns] of groups) {
  g += `              <Group id="Grp.${id}">\n                <Label resid="G.${id}"/>\n                ${icon(`Grp.${id}`)}\n`;
  image(`Grp.${id}`, gIcon);
  ss += `        <bt:String id="G.${id}" DefaultValue="${esc(lab)}"/>\n`;
  for (const [c, l, file] of btns) {
    const act = pane.has(c)
      ? `<Action xsi:type="ShowTaskpane"><TaskpaneId>CHEHTA.Pane</TaskpaneId><SourceLocation resid="Taskpane.${c}.Url"/></Action>`
      : `<Action xsi:type="ExecuteFunction"><FunctionName>${c}</FunctionName></Action>`;
    g += `                <Control xsi:type="Button" id="Btn.${c}">\n                  <Label resid="L.${c}"/>\n                  <Supertip><Title resid="L.${c}"/><Description resid="D.${c}"/></Supertip>\n                  ${icon(c)}\n                  ${act}\n                </Control>\n`;
    image(c, file);
    if (pane.has(c)) urls += `        <bt:Url id="Taskpane.${c}.Url" DefaultValue="${BASE}/taskpane.html?view=${VIEW[c]}"/>\n`;
    ss += `        <bt:String id="L.${c}" DefaultValue="${esc(l)}"/>\n`;
    ls += `        <bt:String id="D.${c}" DefaultValue="${esc(l)} (CHEHTA-PSA_APP)"/>\n`;
  }
  g += `              </Group>\n`;
}

let m = fs.readFileSync('manifest.xml', 'utf8');
m = m.replace(/<!-- Host URLs[^\n]*-->/, `<!-- Host URLs use the GitHub Pages base ${BASE}; regenerate with scripts/gen-ribbon.mjs after changing it. -->`);
m = m.replace(/<Version>[^<]*<\/Version>/, `<Version>${VERSION}</Version>`);
m = m.replace(/<IconUrl DefaultValue="[^"]*"\/>/, `<IconUrl DefaultValue="${BASE}/assets/icons/app-32.png"/>`);
m = m.replace(/<HighResolutionIconUrl DefaultValue="[^"]*"\/>/, `<HighResolutionIconUrl DefaultValue="${BASE}/assets/icons/app-80.png"/>`);
m = m.replace(/<CustomTab id="CHEHTA.Tab">[\s\S]*?<Label resid="Tab.Label"\/>/, `<CustomTab id="CHEHTA.Tab">\n${g}              <Label resid="Tab.Label"/>`);
m = m.replace(/<bt:Images>[\s\S]*?<\/bt:Images>/, `<bt:Images>\n${imgs}      </bt:Images>`);
m = m.replace(/(<bt:String id="GS.Title"[^\n]*\n)[\s\S]*?(      <\/bt:ShortStrings>)/, `$1${ss}$2`);
m = m.replace(/(<bt:String id="GS.Desc"[^\n]*\n)[\s\S]*?(      <\/bt:LongStrings>)/, `$1${ls}$2`);
m = m.replace(/\s*<bt:Url id="Taskpane\.[A-Za-z]+\.Url"[^>]*\/>/g, '');
m = m.replace(/(<bt:Url id="Taskpane.Url"[^\n]*\n)/, `$1${urls}`);
fs.writeFileSync('manifest.xml', m);
console.log(`manifest.xml: ${groups.reduce((n, g2) => n + g2[3].length, 0)} buttons, ${imgs.split('\n').length - 1} images, version ${VERSION}`);
