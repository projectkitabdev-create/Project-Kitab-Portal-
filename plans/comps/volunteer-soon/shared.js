/* Which look to use: the frame names it (ios, android, laptop); a real phone is detected. */
const mark=(location.hash.slice(1)+' '+window.name);const os=(mark.match(/ios|android|laptop/)||[/android/i.test(navigator.userAgent)?'android':/iphone|ipad/i.test(navigator.userAgent)?'ios':'laptop'])[0];
document.body.classList.add(os);if(mark.includes('framed'))document.body.classList.add('framed');
const still=matchMedia('(prefers-reduced-motion:reduce)').matches;
document.querySelector('.page').insertAdjacentHTML('afterbegin','<header class="head"><div class="brand"><img src="icon.png" alt="">Project Kitab</div><button class="sign" type="button">Member sign in</button></header>');
document.body.insertAdjacentHTML('beforeend','<div class="note" role="status"></div>');
let noteT;document.querySelector('.sign').onclick=()=>{const n=document.querySelector('.note');n.textContent='On the real page, this opens Google sign-in for Project Kitab members.';n.classList.add('on');clearTimeout(noteT);noteT=setTimeout(()=>n.classList.remove('on'),3200)};
