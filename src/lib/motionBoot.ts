/* Kept outside any "use client" module: a constant exported from a client module is not readable in a server layout. */
/**
 * Runs before first paint: marks the page as script-driven, so reveal classes may hide content until it scrolls in, unless
 * reduced motion is asked for or the tab is hidden. If the app never boots, everything shows after 1.2 s.
 */
export const MOTION_BOOT =
  "(function(){try{if(matchMedia('(prefers-reduced-motion: reduce)').matches||document.visibilityState==='hidden')return;var d=document.documentElement;d.classList.add('js');setTimeout(function(){if(!window.__pgMotion)d.classList.remove('js')},1200)}catch(e){}})();";
