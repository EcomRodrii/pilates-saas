import { build } from 'esbuild';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { compile } from '@tailwindcss/node';
import { DEFAULT_THEME } from '../lib/theme-schema';
import { resolveBloquesPantalla } from '../lib/portal-home-bloques';

/** CSS del producto y utilidades de los componentes reales, sin arrancar Next. */
export async function cssEditorReal() {
  const raiz = process.cwd();
  const fuentes = await Promise.all(['marco.tsx', 'pagina-app.tsx', 'pagina-widgets.tsx', 'pagina-reservas.tsx'].map(f => readFile(resolve(raiz, 'components/editor-web', f), 'utf8')));
  const compilado = await compile(await readFile(resolve(raiz, 'app/globals.css'), 'utf8'), { base: resolve(raiz, 'app'), onDependency() {} });
  return compilado.build(fuentes.flatMap(f => f.match(/[^\s'"`<>]+/g) ?? []));
}

// Componentes de los tres modos y hook real de publicación de widgets; servicios sintéticos.
export async function bundleEditorReal() {
  const raiz = process.cwd();
  const fixture = { ...DEFAULT_THEME, primary: '#FF0048', logoUrl: '/logo-del-estudio.svg', faviconUrl: '/favicon-del-estudio.png', reservarTitular: 'Horario propio', appAlumnaServidor: 1, appAlumna: { estilo: 'rubor', tipografia: 'geometrica', marca: 'fiel', boton: 'marca', encuadre: 'arriba' }, widgetWeb: { estilo: 'bosque', letra: 'serena' } };
  const virtual: Record<string, string> = {
    'next/navigation': `import {useSyncExternalStore} from 'react';const sub=f=>{addEventListener('editor-url',f);addEventListener('popstate',f);return()=>{removeEventListener('editor-url',f);removeEventListener('popstate',f)}};export const useSearchParams=()=>new URLSearchParams(useSyncExternalStore(sub,()=>location.search,()=>''));const router={push:u=>history.pushState({...history.state},'',u)};export const useRouter=()=>router;`,
    'next/dynamic': `import React,{lazy,Suspense} from 'react';export default function dynamic(loader){const C=lazy(()=>loader().then(C=>({default:C})));return p=><Suspense fallback={<p>Cargando</p>}><C {...p}/></Suspense>;}`,
    'next/link': `import React from 'react';export default function Link(p){return <a {...p}/>}`,
    '@/lib/studio-context': `import {useSyncExternalStore} from 'react';const sub=f=>{addEventListener('estudio-cambiado',f);return()=>removeEventListener('estudio-cambiado',f)};export const useStudio=()=>({studio:useSyncExternalStore(sub,()=>window.__estudio,()=>null)});`,
    '@/lib/permisos': `import {useSyncExternalStore} from 'react';const sub=f=>{addEventListener('estudio-cambiado',f);return()=>removeEventListener('estudio-cambiado',f)};export const useRol=()=>useSyncExternalStore(sub,()=>window.__rol,()=>null);export const usePermisos=()=>({rol:useRol()});`,
    '@/lib/estudio/interruptores-cliente': `export const useInterruptor=nombre=>nombre==='miWebNueva';export const useInterruptorConEspera=()=>true;`,
    '@/lib/billing/entitlements': `export const tieneFeature=()=>true;`,
    '@/lib/api-client': `import {leerWidgetWeb,mismoWidgetWeb} from ${JSON.stringify(resolve(raiz, 'lib/reservar/estilo-web-tipos.ts'))};
      const leer=async()=>structuredClone(window.__tema);
      export const fetchThemePublicado=leer;export const fetchThemeParaEditar=leer;
      export const fetchBloquesPublicado=async()=>structuredClone(window.__bloques);export const guardarBloquesBorradorApi=async(pantalla,bloques)=>{window.__bloques=structuredClone(bloques)};export const publicarBloquesApi=async()=>{};
      export const aplicarEstiloWidgetsApi=async pedido=>{window.__estilos.push(structuredClone(pedido));const anterior=leerWidgetWeb(window.__tema.widgetWeb);
        if(!mismoWidgetWeb(anterior,pedido.esperado))return {ok:false,motivo:'cambiado',mensaje:'Otra pestaña ha cambiado el estilo. Revisa antes de aplicar.'};
        window.__tema.widgetWeb=structuredClone(pedido.estilo);return {ok:true,aplicado:pedido.estilo,anterior}};
      export const publicarThemeApi=async campos=>{const id=window.__estudio.id;window.__envios.push(structuredClone(campos));window.__enviosPorEstudio.push({id,campos:structuredClone(campos)});
        if(window.__rechazarTema)return {ok:false,errores:[{mensaje:'Cambio rechazado por el servidor.'}]};
        window.__temas[id]={...window.__temas[id],...campos};return {ok:true,theme:structuredClone(window.__temas[id])}};`,
    '@/lib/pagina-publica-cliente': `export const leerPaginaPublica=async()=>({oculta:false});`,
    '@/components/widgets/usar-constructor': `import {useEstiloWeb} from ${JSON.stringify(resolve(raiz, 'components/widgets/usar-estilo-web.ts'))};
      import {WIDGETS} from ${JSON.stringify(resolve(raiz, 'lib/widgets/catalogo.ts'))};
      export const useConstructorWidgets=()=>({estiloWeb:useEstiloWeb(),w:WIDGETS.find(w=>w.id==='horario')??WIDGETS[0],setActivoId:()=>{},metodo:'iframe',piezas:[],contenido:{tipo:'iframe',src:'http://editor.local/reservar/estudio?vista-previa=1'},datos:{proximasClases:[]},dominiosAutorizados:[],guardarDominios:async()=>{},direccionWeb:'https://mi-estudio.example'});`,
    '@/components/widgets/estilo-web': `import React from 'react';export function EstiloWeb({estado,soloLectura}){return <div><button disabled={soloLectura} onClick={()=>estado.cambiar({estilo:'luz'})}>Elegir Luz</button><output aria-label="Base de widgets">{estado.base?.colorPrimario} · {estado.base?.app.tipografia}</output><output aria-label="Estilo de widgets en borrador">{estado.borrador.estilo}</output><output aria-label="Estilo de widgets publicado">{estado.publicado?.estilo}</output></div>};export function ConfirmarEstiloEnTuWeb({abierto,onConfirmar}){return abierto?<button onClick={onConfirmar}>Confirmar estilo en mi web</button>:null;}`,
    '@/components/widgets/paso-ponlo': `export const PasoPonlo=()=>null;`,
    '@/components/widgets/dominios': `export const GestionDominios=()=>null;`,
    '@/components/theme/inspector-campos-form': `export const CamposForm=()=>null;`,
    '@/components/apariencia/guardado-al-momento': `import React from 'react';export const PortadaApp=()=> <p>Portada del estudio</p>;export const TituloEntrada=()=> <p>Titular de entrada del estudio</p>;`,
    '@/components/apariencia/app-en-el-movil': `import React from 'react';export const AppEnElMovil=()=> <p>Enlace y QR de mi estudio</p>;`,
    '@/components/apariencia/mi-app-de-tienda': `export const MiAppDeTienda=()=>null;`,
    '@/components/configuracion/contenido-app/contenido-de-tu-app': `import React from 'react';export const ContenidoDeTuApp=()=> <p>Contenido propio</p>;`,
    '@/components/configuracion/tab-descubre': `export const TabDescubre=()=>null;`,
    '@/components/configuracion/contenido-app/secciones-del-inicio': `export const SeccionesDelInicio=()=>null;`,
  };
  const r = await build({ stdin: { contents: `import React from 'react';import{createRoot}from'react-dom/client';import EntradaEditor from'./app/(dashboard)/configuracion/editor-web/page';
    window.__estudio={id:'sintetico',slug:'estudio',nombre:'Mi estudio',plan:'ESTUDIO',subscriptionStatus:'active',logoUrl:'/logo-del-estudio.svg'};
    window.__rol=new URLSearchParams(location.search).get('rol')==='manager'?'MANAGER':'PROPIETARIO';
    window.__temas={sintetico:${JSON.stringify(fixture)},segundo:{...${JSON.stringify(fixture)},primary:'#245C42',appAlumna:{estilo:'arena',tipografia:'editorial',marca:'fiel',boton:'marca',encuadre:'arriba'}}};
    Object.defineProperty(window,'__tema',{get:()=>window.__temas[window.__estudio.id],set:t=>window.__temas[window.__estudio.id]=t});
    window.__envios=[];window.__enviosPorEstudio=[];window.__estilos=[];window.__bloques=${JSON.stringify(resolveBloquesPantalla(null,'reservar').publicado)};
    if(new URLSearchParams(location.search).get('marca')==='verde'){window.__tema.primary='#245C42';window.__tema.text='#F3E4CD';window.__tema.appAlumna={...window.__tema.appAlumna,estilo:'arena',tipografia:'editorial'};}
    for(const k of ['pushState','replaceState']){const f=history[k].bind(history);history[k]=(...a)=>{f(...a);dispatchEvent(new Event('editor-url'));};}
    createRoot(document.getElementById('root')).render(<EntradaEditor/>);`, resolveDir: raiz, loader: 'tsx' },
    absWorkingDir: raiz, bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic',
    plugins: [{ name: 'servicios-aislados', setup(b) {
      b.onResolve({ filter: /.*/ }, a => virtual[a.path] ? { path: a.path, namespace: 'servicio' } : undefined);
      b.onLoad({ filter: /.*/, namespace: 'servicio' }, a => ({ contents: virtual[a.path], loader: 'tsx', resolveDir: raiz }));
    } }],
  });
  return r.outputFiles[0].text;
}
