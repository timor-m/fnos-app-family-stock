import {ref,readonly} from 'vue';
type Theme = 'light'|'dark';
const storageKey='family-stock:theme';
const theme=ref<Theme>('light');
function applyTheme(value:Theme){
 theme.value=value;
 document.documentElement.dataset.theme=value;
 document.querySelector('meta[name="theme-color"]')?.setAttribute('content',value==='dark'?'#151b18':'#f3f4f0');
}
export function initializeTheme(){
 let value:Theme='light';
 try{if(localStorage.getItem(storageKey)==='dark')value='dark';}catch{/* Theme switching remains usable without browser storage. */}
 applyTheme(value);
}
export function useTheme(){
 function toggleTheme(){
  const value=theme.value==='dark'?'light':'dark';applyTheme(value);
  try{localStorage.setItem(storageKey,value);}catch{/* Keep the current page usable when preferences cannot be saved. */}
 }
 return {theme:readonly(theme),toggleTheme};
}
