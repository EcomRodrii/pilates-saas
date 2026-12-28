import { test, expect } from '@playwright/test';
import { build } from 'esbuild';
let bundle: string;
test.beforeAll(async () => {
  const r = await build({ stdin: { contents: `import{llevarAlTitulo}from'./components/widgets/lleva-al-titulo';window.__llevar=()=>llevarAlTitulo(document.getElementById('titulo'));`, loader:'ts',resolveDir:process.cwd() },bundle:true,write:false,platform:'browser',format:'iife' });
  bundle=r.outputFiles[0].text;
});
for(const editor of [false,true]) test(`scroll conserva la frontera del editor (${editor ? 'editor' : 'legacy'})`,async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.route('http://editor.local/**',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:`<style>body{margin:0;min-height:4000px}#caja{height:300px;overflow-y:auto;margin-top:100px}#titulo{margin-top:1000px;height:40px}#fin{height:1000px}</style><div ${editor?'data-testid="editor-web"':''}><div id="caja"><h2 id="titulo">Paso real</h2><div id="fin"></div></div></div><script>${bundle}</script>`}));
  await page.goto('http://editor.local');
  await page.evaluate(()=>(window as any).__llevar());
  const posicion=await page.evaluate(()=>({ventana:scrollY,caja:document.getElementById('caja')!.scrollTop}));
  if(editor){expect(posicion.ventana).toBe(0);expect(posicion.caja).toBeGreaterThan(500);}
  else{expect(posicion.caja).toBe(0);expect(posicion.ventana).toBeGreaterThan(500);}
});
