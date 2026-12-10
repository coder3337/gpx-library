/* Runs before first paint: if this tab still holds a valid sign-in, hide the sign-in screen so a refresh doesn't flash it. */
try{var s=JSON.parse(sessionStorage.getItem('gpx.sess')||'null');if(s&&s.t&&s.email&&s.exp>Date.now()+30000)document.documentElement.classList.add('sess')}catch(e){}
