const parameters = new URLSearchParams(location.search);
// Keep existing equipment links and authentication callbacks at the root working.
if (['radio','demo','view','auth_code','state'].some(key=>parameters.has(key))) {
  location.replace(new URL(`./festival-radios/${location.search}${location.hash}`,location.href));
} else {
  const icons={calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18M8 15h3m3 0h2"/>',stage:'<path d="M3 19h18M5 19V5h14v14M5 8h14M8 8v4m8-4v4M8 16h8"/>',radio:'<path d="M8 8V3M6 8h12v13H6zM9 11h6M9 15h6M9 18h3M15 3v2"/>',receipt:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>'};
  const root=document.getElementById('apps');
  try {
    const response=await fetch('apps.json?v=schedule-liff-1');if(!response.ok)throw new Error('apps');
    const apps=await response.json();
    const links=apps.map(app=>{
      if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(app.id))throw new Error('app path');
      const launchUrl=app.launchUrl||app.url;
      if(launchUrl&&new URL(launchUrl).protocol!=='https:')throw new Error('app URL');
      const link=document.createElement('a');link.className='app-link';link.href=launchUrl||`./${app.path??app.id}/`;
      const icon=document.createElement('span');icon.className='app-icon';icon.setAttribute('aria-hidden','true');icon.innerHTML=`<svg viewBox="0 0 24 24">${icons[app.icon]||icons.receipt}</svg>`;
      const text=document.createElement('span');text.className='app-text';const title=document.createElement('strong');title.textContent=app.title;
      const description=document.createElement('small');description.textContent=app.description;
      const arrow=document.createElement('span');arrow.className='arrow';arrow.textContent='›';arrow.setAttribute('aria-hidden','true');
      text.append(title,description);link.append(icon,text,arrow);return link;
    });root.replaceChildren(...links);
  } catch {
    root.replaceChildren();for(const [url,title] of [['festival-radios/','トランシーバー管理'],['shipping/','機材リスト'],['recipt/','領収書'],['invoice/','請求書'],['stage-plan/','ステージ図面'],['Lightingconsole/','照明卓'],['mg12practice/','MG12 操作練習'],['https://app.urakatabu.com/lmc/app/admin','LMCアプリ（管理）'],['https://admin.urakatabu.com','裏方部CMS（HPの編集）'],['https://liff.line.me/2008162165-Z3QrhDFr','日程・シフト管理']]){const link=document.createElement('a');link.className='app-link';link.href=url;link.textContent=title;root.append(link);}
  }
}
