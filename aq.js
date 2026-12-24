/* Counts visits and the steps towards an order (dish opened, tray, checkout, call, WhatsApp) for the restaurant's dashboard.
   No cookies and nothing saved on the phone; the server keeps no IP address. Loaded by the ordering page and the search pages. */
(function(){
  var done={},q=new URLSearchParams(location.search),ua=navigator.userAgent;
  var app=/Instagram/i.test(ua)?'instagram':/FBAN|FBAV|FB_IAB/i.test(ua)?'facebook':/TikTok|musical_ly|BytedanceWebview/i.test(ua)?'tiktok':'';
  var utm=q.get('utm_source')||(q.has('ttclid')?'tiktok':q.has('gclid')?'google':q.has('fbclid')?'facebook':'');
  var ref='';try{ref=document.referrer?new URL(document.referrer).hostname:''}catch(e){}
  window.AQT=function(t){
    if(done[t])return;done[t]=1;
    try{fetch('/api/v',{method:'POST',keepalive:true,headers:{'content-type':'application/json'},body:JSON.stringify({t:t,u:utm,r:ref,a:app,p:location.pathname.replace(/index\.html$/,'')})}).catch(function(){})}catch(e){}
  };
  AQT('visit');
  document.addEventListener('click',function(e){
    var a=e.target.closest&&e.target.closest('a[href]');if(!a)return;
    if(/^tel:/.test(a.href))AQT('call');else if(/wa\.me/.test(a.href)&&!/text=/.test(a.href))AQT('whatsapp');
  },true);
})();
