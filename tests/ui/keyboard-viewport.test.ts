import {afterEach,expect,it,vi} from 'vitest';
import {initializeKeyboardViewport,revealFocusedField} from '../../packages/ui/src/composables/useKeyboardViewport';

let dispose:undefined|(()=>void);
afterEach(()=>{dispose?.();dispose=undefined;document.body.innerHTML='';vi.restoreAllMocks();});

it('removes the device safe area only while an edit field opens the soft keyboard',async()=>{
 const viewport=new EventTarget() as EventTarget&{height:number;scale:number};
 Object.defineProperties(viewport,{height:{value:300,writable:true},scale:{value:1,writable:true}});
 Object.defineProperty(window,'visualViewport',{value:viewport,configurable:true});
 Object.defineProperty(window,'innerHeight',{value:800,writable:true,configurable:true});
 document.body.innerHTML='<input id="field" />';
 dispose=initializeKeyboardViewport();
 const input=document.getElementById('field')!;
 input.focus();document.dispatchEvent(new Event('focusin'));
 await new Promise(resolve=>requestAnimationFrame(resolve));
 expect(document.documentElement.hasAttribute('data-keyboard-open')).toBe(true);
 viewport.height=800;viewport.dispatchEvent(new Event('resize'));
 await new Promise(resolve=>requestAnimationFrame(resolve));
 expect(document.documentElement.hasAttribute('data-keyboard-open')).toBe(false);
 viewport.height=790;viewport.dispatchEvent(new Event('resize'));
 await new Promise(resolve=>requestAnimationFrame(resolve));
 expect(document.documentElement.hasAttribute('data-keyboard-open')).toBe(false);
 viewport.height=300;viewport.dispatchEvent(new Event('resize'));
 await new Promise(resolve=>requestAnimationFrame(resolve));
 expect(document.documentElement.hasAttribute('data-keyboard-open')).toBe(true);
 input.blur();document.dispatchEvent(new Event('focusout'));
 await new Promise(resolve=>requestAnimationFrame(resolve));
 expect(document.documentElement.hasAttribute('data-keyboard-open')).toBe(false);
});

it('scrolls only the overflowing ancestor needed to reveal the focused field',()=>{
 Object.defineProperty(window,'visualViewport',{value:{height:300,offsetTop:0},configurable:true});
 document.body.innerHTML='<div id="region"><input id="field" /></div>';
 const region=document.getElementById('region')!,field=document.getElementById('field')!;
 region.style.overflowY='auto';let scrollTop=0;
 Object.defineProperties(region,{scrollHeight:{value:300},clientHeight:{value:100},scrollTop:{get:()=>scrollTop,set:value=>{scrollTop=value;}}});
 region.getBoundingClientRect=()=>({top:100,bottom:200} as DOMRect);
 field.getBoundingClientRect=()=>({top:180,bottom:220} as DOMRect);
 field.focus();revealFocusedField();
 expect(scrollTop).toBe(32);
 field.getBoundingClientRect=()=>({top:148,bottom:188} as DOMRect);revealFocusedField();
 expect(scrollTop).toBe(32);
});
