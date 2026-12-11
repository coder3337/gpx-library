/* Runs before first paint: hide the sign-in screen when this tab still holds a valid sign-in,
   or when the page was opened from a read-only share link, so neither flashes the sign-in screen. */
try{if(/^#r=/.test(location.hash))document.documentElement.classList.add('viewer');
var s=JSON.parse(sessionStorage.getItem('gpx.sess')||'null');if(s&&s.t&&s.email&&s.exp>Date.now()+30000)document.documentElement.classList.add('sess')}catch(e){}
