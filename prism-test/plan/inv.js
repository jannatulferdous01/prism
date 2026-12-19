const wb=require('./wb.json');const fs=require('fs');
const isCase=r=>/^[A-Z][A-Z0-9]*(-[A-Z0-9]+)*-\d+[A-Z]?$/.test((r[0]||'').trim());
const H=['id','feature','phase','cat','desc','data','pre','steps','exp','sev','status'];
const obj=(r,sheet)=>{const o={sheet};H.forEach((h,i)=>o[h]=(r[i]||'').trim());return o;};
const cases=[];const seen=new Set();
for(const r of wb['Regression Test Suite'].filter(isCase)){const o=obj(r,'Regression Test Suite');if(!seen.has(o.id)){seen.add(o.id);cases.push(o);}}
for(const s of ['Prompt Lab','File Generation','Languages and RTL','Notifications','Image Studio'])
 for(const r of wb[s].filter(isCase)){const o=obj(r,s);if(seen.has(o.id))continue;seen.add(o.id);cases.push(o);}
const T=c=>[c.desc,c.data,c.pre,c.steps,c.exp].join(' \n ');
const rules=[
 ['EXCL-payment',c=>c.feature==='Payments and Partners'||/\b(stripe|bkash|checkout|microsite|partner|webhook|invoice|refund|buys?|bought|purchas\w*|pays?|paid with|card payment|gateway)\b/i.test(T(c))],
 ['EXCL-deferred',c=>/deferred|later phase/i.test(c.phase)],
 ['EXCL-notbuilt',c=>/\b(games?|archived? chats?|share link|edit (the |a )?message|regenerate|ask another ai|drag|reorder panes|project memory|memory facts|2fa|two-factor|support tickets?|broadcast|announcement|slack|allow past limit|partner log|token pack form|pwa|feature flag|variation|apple|reasoning effort|model order|guide)\b/i.test(T(c))],
 ['EXCL-translator',c=>/translator/i.test(c.feature)],
 ['MANUAL-voice',c=>/\b(voice|microphone|mic|speak)\b/i.test(T(c))],
 ['MANUAL-forbidden-admin',c=>/\b(api key|multiplier|token price|markup|price per)\b/i.test(T(c))&&/ADMIN|console/i.test(T(c))],
 ['BLOCKED-dev-support',c=>/\b(dev (forces?|seeds?|sets?)|force[sd]? (a |the )?(model|file|failure|timeout)|seed(ed)?|test clock|midnight|90-day|renewal|time out|timeout|wait (24|a day)|next day|tomorrow)\b/i.test(T(c))],
 ['BLOCKED-other-account',c=>/\b(PAID-S2?|PAID-Y|PAID-L|PAID-P|PAID-B|PAID-DEL|ADMIN-SUP|ADMIN-AN|FREE-NEW|new (free )?(user|account)|sign[- ]?up|google|otp|sms|phone)\b/i.test(T(c))],
];
for(const c of cases){
 c.cls=(rules.find(([k,f])=>f(c))||[''])[0];
 const admin=/^Admin/.test(c.feature)||/ADMIN-SA|console/i.test(T(c));
 const mut=/\b(chang\w*|edit\w*|sets?|toggl\w*|turn\w* (off|on)|switch\w* (off|on)|disabl\w*|enabl\w*|creat\w*|adds?|delet\w*|remov\w*|saves?|ticks?|untick\w*|upload\w*|publish\w*|unpublish|archiv\w*|hides?|assign\w*|grants?|gives?|freez\w*|bans?|warns?)\b/i.test(c.steps);
 const ai=/\b(sends?|asks?|answer\w*|prompts?|generat\w*|reply|replies|search(es)? the web|web search|consensus|merge[sd]?|chat with|make[s]? (a|an) (image|file|pdf|docx|pptx|xlsx))\b/i.test(c.steps+' '+c.desc)&&!/^Admin/.test(c.feature);
 c.admin=admin; c.adminMut=admin&&mut; c.ai=ai;
 if(!c.cls) c.cls = c.adminMut?'AUTO-admin-change':(ai?'AUTO-ai':'AUTO-ui');
}
fs.writeFileSync('inventory.json',JSON.stringify(cases,null,1));
const tally={};for(const c of cases){const k=c.sheet==='Regression Test Suite'?c.feature:c.sheet+' (sheet)';tally[k]??={};tally[k][c.cls]=(tally[k][c.cls]||0)+1;}
const tot={};cases.forEach(c=>tot[c.cls]=(tot[c.cls]||0)+1);
console.log(cases.length,tot);for(const[k,v]of Object.entries(tally))console.log(k.padEnd(34),JSON.stringify(v));
