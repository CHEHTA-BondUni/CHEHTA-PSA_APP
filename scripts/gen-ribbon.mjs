import fs from 'fs';
const groups=[["Inputs","Model Inputs",[["defineDistribution","Distribution"],["defineOutput","Output"],["defineCorrelation","Correlation"],["defineSimtable","Simtable"],["defineScenarios","Scenarios"]]],
["Run","Run PSA",[["openSettings","Settings"],["runPreflight","Pre-Flight Check"],["runSimulate","Simulate"]]],
["Value","Value & Results",[["openResults","Results Dashboard"],["openCEPlane","CE Plane"],["openCEAC","CEAC / CEAF"],["openEVPI","EVPI / EVPPI"],["openTornado","Tornado"]]],
["Export","Validation & Export",[["exportToSheet","Export to Sheet"],["exportRBundle","R Validation Bundle"]]],
["Learn","Learn",[["openBriggs","Briggs Examples"],["openAbout","About / Docs"]]]];
const pane=new Set(["defineDistribution","defineOutput","defineSimtable","defineScenarios","openSettings","runPreflight","runSimulate","openBriggs","openAbout"]);
const esc=s=>s.replace(/&/g,'&amp;');
const icon='<Icon><bt:Image size="16" resid="Icon.16"/><bt:Image size="32" resid="Icon.32"/><bt:Image size="80" resid="Icon.80"/></Icon>';
let g='',ss='',ls='',urls='';
const VIEW={defineDistribution:'distribution',defineOutput:'output',defineSimtable:'simtable',defineScenarios:'scenarios',openSettings:'settings',runPreflight:'preflight',runSimulate:'simulate',openBriggs:'examples',openAbout:'about'};
for(const [id,lab,btns] of groups){
 g+=`              <Group id="Grp.${id}">\n                <Label resid="G.${id}"/>\n                ${icon}\n`;
 ss+=`        <bt:String id="G.${id}" DefaultValue="${esc(lab)}"/>\n`;
 for(const [c,l] of btns){
  const act=pane.has(c)?`<Action xsi:type="ShowTaskpane"><TaskpaneId>CHEHTA.Pane</TaskpaneId><SourceLocation resid="Taskpane.${c}.Url"/></Action>`:`<Action xsi:type="ExecuteFunction"><FunctionName>${c}</FunctionName></Action>`;
  g+=`                <Control xsi:type="Button" id="Btn.${c}">\n                  <Label resid="L.${c}"/>\n                  <Supertip><Title resid="L.${c}"/><Description resid="D.${c}"/></Supertip>\n                  ${icon}\n                  ${act}\n                </Control>\n`;
  if(pane.has(c)) urls+=`        <bt:Url id="Taskpane.${c}.Url" DefaultValue="https://localhost:3000/taskpane.html?view=${VIEW[c]}"/>\n`;
  ss+=`        <bt:String id="L.${c}" DefaultValue="${esc(l)}"/>\n`;
  ls+=`        <bt:String id="D.${c}" DefaultValue="${esc(l)} (CHEHTA-PSA_APP)"/>\n`;
 }
 g+=`              </Group>\n`;
}
let m=fs.readFileSync('manifest.xml','utf8');
m=m.replace(/<CustomTab id="CHEHTA.Tab">[\s\S]*?<Label resid="Tab.Label"\/>/,`<CustomTab id="CHEHTA.Tab">\n${g}              <Label resid="Tab.Label"/>`);
m=m.replace(/(<bt:String id="GS.Title"[^\n]*\n)[\s\S]*?(      <\/bt:ShortStrings>)/,`$1${ss}$2`);
m=m.replace(/(<bt:String id="GS.Desc"[^\n]*\n)[\s\S]*?(      <\/bt:LongStrings>)/,`$1${ls}$2`);
m=m.replace(/\s*<bt:Url id="Taskpane\.[A-Za-z]+\.Url"[^>]*\/>/g,'');
m=m.replace(/(<bt:Url id="Taskpane.Url"[^\n]*\n)/,`$1${urls}`);
fs.writeFileSync('manifest.xml',m);
