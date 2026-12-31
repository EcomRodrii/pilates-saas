import { build } from 'esbuild';
import { resolve } from 'node:path';
import { readFile, readdir } from 'node:fs/promises';
import { compile } from '@tailwindcss/node';
import { DEFAULT_THEME } from '../lib/theme-schema';
import { resolveBloquesPantalla } from '../lib/portal-home-bloques';
import { CONFIG_POR_DEFECTO } from '../lib/widgets/config';
import { firmaCodigo } from '../lib/widgets/integracion';
import { widgetPorId, esDisponible } from '../lib/widgets/catalogo';

/** CSS del producto y utilidades de los componentes reales, sin arrancar Next. */
export async function cssEditorReal() {
  const raiz = process.cwd();
  async function fuentesEn(dir: string): Promise<string[]> {
    const entradas = await readdir(dir, { withFileTypes: true });
    return (await Promise.all(entradas.map(e => e.isDirectory() ? fuentesEn(resolve(dir, e.name)) : e.name.endsWith('.tsx') ? readFile(resolve(dir, e.name), 'utf8').then(s => [s]) : []))).flat();
  }
  const fuentes = await Promise.all(['marco.tsx', 'pagina-app.tsx', 'pagina-widgets.tsx', 'pagina-reservas.tsx'].map(f => readFile(resolve(raiz, 'components/editor-web', f), 'utf8')));
  fuentes.push(...await fuentesEn(resolve(raiz, 'components/widgets')), ...await fuentesEn(resolve(raiz, 'components/ui')), ...await fuentesEn(resolve(raiz, 'components/configuracion/contenido-app')));
  const compilado = await compile(await readFile(resolve(raiz, 'app/globals.css'), 'utf8'), { base: resolve(raiz, 'app'), onDependency() {} });
  return compilado.build(fuentes.flatMap(f => f.match(/[^\s'"`<>]+/g) ?? []));
}

// Componentes de los tres modos y hook real de publicación de widgets; servicios sintéticos.
export async function bundleEditorReal({ constructorCompleto = false }: { constructorCompleto?: boolean } = {}) {
  const raiz = process.cwd();
  const fixture = { ...DEFAULT_THEME, primary: '#FF0048', logoUrl: '/logo-del-estudio.svg', faviconUrl: '/favicon-del-estudio.png', reservarTitular: 'Horario propio', appAlumnaServidor: 1, appAlumna: { estilo: 'rubor', tipografia: 'geometrica', marca: 'fiel', boton: 'marca', encuadre: 'arriba' }, widgetWeb: { estilo: 'bosque', letra: 'serena' } };
  const horario = widgetPorId('horario');
  if (!esDisponible(horario)) throw new Error('Falta el horario en el fixture');
  const configCopiada = { ...CONFIG_POR_DEFECTO, metodo: 'iframe' as const, soloHorario: false };
  const piezaCopiada = { id: 'Ab3dE5gH9k', config: configCopiada, actualizadoEn: '2026-12-28T09:00:00Z' };
  const copiaGuardada = { firma: firmaCodigo({ widget: horario, config: configCopiada, origen: 'http://editor.local', slug: 'estudio', pieza: piezaCopiada.id }, 'iframe'), en: '2026-12-28T09:00:00Z', metodo: 'iframe', pieza: piezaCopiada.id, config: configCopiada };
  const virtual: Record<string, string> = {
    'next/navigation': `import {useSyncExternalStore} from 'react';const sub=f=>{addEventListener('editor-url',f);addEventListener('popstate',f);return()=>{removeEventListener('editor-url',f);removeEventListener('popstate',f)}};export const useSearchParams=()=>new URLSearchParams(useSyncExternalStore(sub,()=>location.search,()=>''));const router={push:u=>history.pushState({...history.state},'',u)};export const useRouter=()=>router;`,
    'next/dynamic': `import React,{lazy,Suspense} from 'react';export default function dynamic(loader){const C=lazy(()=>loader().then(C=>({default:C})));return p=><Suspense fallback={<p>Cargando</p>}><C {...p}/></Suspense>;}`,
    'next/link': `import React from 'react';export default function Link(p){return <a {...p}/>}`,
    '@/lib/studio-context': `import {useSyncExternalStore} from 'react';const sub=f=>{addEventListener('estudio-cambiado',f);return()=>removeEventListener('estudio-cambiado',f)};export const useStudio=()=>({studio:useSyncExternalStore(sub,()=>window.__estudio,()=>null)});`,
    '@/lib/permisos': `import {useSyncExternalStore} from 'react';const sub=f=>{addEventListener('estudio-cambiado',f);return()=>removeEventListener('estudio-cambiado',f)};export const useRol=()=>useSyncExternalStore(sub,()=>window.__rol,()=>null);export const usePermisos=()=>({rol:useRol()});`,
    '@/lib/estudio/interruptores-cliente': `export const useInterruptor=nombre=>nombre==='miWebNueva';export const useInterruptorConEspera=nombre=>nombre!=='bio';`,
    // Bio va apagada y tiene su propia pantalla: fuera de este empaquetado.
    './pagina-bio': 'export const PaginaBioEditor=()=>null;',
    '@/lib/estudio/panel-nuevo-cliente': `export const usePanelNuevo=()=>true;export const useMiWebNueva=()=>true;export const useShellNuevo=()=>false;`,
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
    '@/lib/pagina-publica-cliente': `export const leerPaginaPublica=async()=>{window.__lecturasOculta++;return window.__oculta==='error'?null:{oculta:window.__oculta==='si'}};`,
    '@/components/widgets/usar-constructor': `import {useEstiloWeb} from ${JSON.stringify(resolve(raiz, 'components/widgets/usar-estilo-web.ts'))};
      import {WIDGETS} from ${JSON.stringify(resolve(raiz, 'lib/widgets/catalogo.ts'))};
      import {useRol} from '@/lib/permisos';import{useStudio}from'@/lib/studio-context';
      export const useConstructorWidgets=({slug,showToast})=>({slug,showToast,studio:useStudio().studio,rol:useRol(),copiados:{},configsCopiadas:{},publicacion:{publicadas:{},estado:'listo'},guardado:null,estiloWeb:useEstiloWeb(),w:WIDGETS.find(w=>w.id==='horario')??WIDGETS[0],setActivoId:()=>{},metodo:'iframe',piezas:[],contenido:{tipo:'iframe',src:'http://editor.local/reservar/estudio?vista-previa=1'},datos:{proximasClases:[]},dominiosAutorizados:[],guardarDominios:async()=>{},direccionWeb:'https://mi-estudio.example'});`,
    '@/components/widgets/estilo-web': `import React from 'react';export function EstiloWeb({estado,soloLectura}){return <div><button disabled={soloLectura} onClick={()=>estado.cambiar({estilo:'luz'})}>Elegir Luz</button><output aria-label="Base de widgets">{estado.base?.colorPrimario} · {estado.base?.app.tipografia}</output><output aria-label="Estilo de widgets en borrador">{estado.borrador.estilo}</output><output aria-label="Estilo de widgets publicado">{estado.publicado?.estilo}</output></div>};export function ConfirmarEstiloEnTuWeb({abierto,onConfirmar}){return abierto?<button onClick={onConfirmar}>Confirmar estilo en mi web</button>:null;}`,
    '@/components/widgets/v2/tu-web-widgets': `import React from 'react';import{EstiloWeb}from'@/components/widgets/estilo-web';import{BarraPublicarEnMiWeb}from ${JSON.stringify(resolve(raiz, 'components/widgets/v2/barra-publicar.tsx'))};export function ContenidoTuWebWidgets({s,barra}){return <><EstiloWeb estado={s.estiloWeb} soloLectura={s.rol!=='PROPIETARIO'}/><BarraPublicarEnMiWeb s={s} barra={barra} sinBotonPublicar/></>}`,
    '@/components/widgets/constructor-widgets': `export const ContenidoConstructorWidgets=()=>null;`,
    '@/components/configuracion/tab-api': `export const TabApi=()=>null;`,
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
  if (constructorCompleto) {
    virtual['@/lib/portal-storage'] = 'export const subirBannerEstudio=async()=>{throw new Error(\"Subida fuera del fixture\")};export const eliminarBannerEstudio=async()=>{};export const subirImagenBanner=async()=>({error:"sin almacén en esta prueba"});';
    virtual['@/lib/db/supabase-portal'] = 'export const supabasePortal={auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}};export const crearClienteAuxiliarPortal=()=>supabasePortal;';
    virtual['@/components/configuracion/tab-crecimiento-web'] = 'export const TabCrecimientoWeb=()=>null;';
    for (const id of ['@/components/widgets/usar-constructor', '@/components/widgets/v2/tu-web-widgets', '@/components/widgets/constructor-widgets', '@/components/widgets/estilo-web', '@/components/widgets/paso-ponlo', '@/components/widgets/dominios', '@/components/configuracion/tab-api', '@/components/configuracion/contenido-app/contenido-de-tu-app', '@/components/configuracion/contenido-app/secciones-del-inicio']) delete virtual[id];
    virtual['@/lib/api-client'] += 'export const authHeader=async()=>({});export const portalAuthHeader=authHeader;export const cargarDatosPublicos=async()=>({studio:null,sesiones:[],tiposClase:[],salas:[],instructores:[],aforoReservas:[]});';
    virtual['@/lib/supabase-data'] = 'export const dbEmbudoWidgetPorOrigen=async()=>[];export const dbWidgetVistos=async()=>[];export const dbWidgetPiezas=async()=>structuredClone(window.__piezas);';
    virtual['@/lib/studio-context'] = `import {useSyncExternalStore}from'react';const sub=f=>{addEventListener('estudio-cambiado',f);return()=>removeEventListener('estudio-cambiado',f)};const vacias=[];export const useStudio=()=>({studio:useSyncExternalStore(sub,()=>window.__estudio,()=>null),sesiones:vacias,tiposClase:vacias,salas:vacias,instructores:vacias,planesTarifa:vacias,citasServicios:vacias,bannersPortal:window.__banners,novedadesEstudio:window.__avisos,contenidoPortal:window.__contenido,updateMensajeDestacado:async texto=>{window.__mensajes.push(texto);window.__contenido={mensajeDestacado:texto};window.__estudio={...window.__estudio};dispatchEvent(new Event('estudio-cambiado'));return {ok:true}},dataLoaded:true,updateStudio:async cambios=>{window.__estudio={...window.__estudio,...cambios};window.__ajustes.push(cambios);dispatchEvent(new Event('estudio-cambiado'));return {ok:true}},reflejarStudioGuardado:cambios=>{window.__estudio={...window.__estudio,...cambios};dispatchEvent(new Event('estudio-cambiado'))}});`;
    virtual['@/lib/estudio/panel-nuevo-cliente'] = `export const usePanelNuevo=()=>window.__panel!==false;export const useMiWebNueva=()=>window.__variante!=='anterior';export const useShellNuevo=()=>false;`;
  }
  const r = await build({ stdin: { contents: `import React,{useSyncExternalStore} from 'react';import{createRoot}from'react-dom/client';import EntradaEditor from'./app/(dashboard)/configuracion/editor-web/page';
    ${constructorCompleto ? "import{ConstructorWidgets}from'./components/widgets/constructor-widgets';" : ''}
    window.__estudio={id:'sintetico',slug:'estudio',nombre:'Mi estudio',plan:'ESTUDIO',subscriptionStatus:'active',logoUrl:'/logo-del-estudio.svg'};
    window.__rol=new URLSearchParams(location.search).get('rol')==='manager'?'MANAGER':'PROPIETARIO';
    window.__temas={sintetico:${JSON.stringify(fixture)},segundo:{...${JSON.stringify(fixture)},primary:'#245C42',appAlumna:{estilo:'arena',tipografia:'editorial',marca:'fiel',boton:'marca',encuadre:'arriba'}}};
    Object.defineProperty(window,'__tema',{get:()=>window.__temas[window.__estudio.id],set:t=>window.__temas[window.__estudio.id]=t});
    window.__envios=[];window.__enviosPorEstudio=[];window.__estilos=[];window.__bloques=${JSON.stringify(resolveBloquesPantalla(null,'reservar').publicado)};
    window.__oculta=new URLSearchParams(location.search).get('oculta');window.__lecturasOculta=0;window.__panel=new URLSearchParams(location.search).get('panel')!=='anterior';window.__variante=new URLSearchParams(location.search).get('variante');window.__banners=[{id:'b1',imagenUrl:'http://editor.local/foto.png',titulo:'Taller',texto:null,linkTipo:'ninguno',linkValor:'',ubicacion:['home'],activo:true,orden:0,fechaInicio:null,fechaFin:null}];window.__avisos=[{id:'n1',titulo:'Cerramos el lunes',texto:null,activo:true,fechaInicio:null,fechaFin:null}];window.__contenido={mensajeDestacado:'Bienvenidas'};window.__mensajes=[];window.__ajustes=[];window.__estudio.widgetBuilder={_web:{plataforma:'wordpress'}};
    window.__piezas={};if(new URLSearchParams(location.search).get('copiada')==='si'){window.__piezas.horario=${JSON.stringify(piezaCopiada)};window.__estudio.widgetBuilder.horario={...${JSON.stringify(configCopiada)},soloHorario:true,copiado:${JSON.stringify(copiaGuardada)}}};
    if(new URLSearchParams(location.search).get('marca')==='verde'){window.__tema.primary='#245C42';window.__tema.text='#F3E4CD';window.__tema.appAlumna={...window.__tema.appAlumna,estilo:'arena',tipografia:'editorial'};}
    for(const k of ['pushState','replaceState']){const f=history[k].bind(history);history[k]=(...a)=>{f(...a);dispatchEvent(new Event('editor-url'));};}
    const sub=f=>{addEventListener('editor-url',f);addEventListener('popstate',f);return()=>{removeEventListener('editor-url',f);removeEventListener('popstate',f)}};
    function MarcoDePrueba(){const ruta=useSyncExternalStore(sub,()=>location.pathname+location.search,()=>location.pathname);${constructorCompleto ? "if(new URLSearchParams(location.search).get('fueraEditor')==='si')return <ConstructorWidgets slug='estudio' showToast={()=>{}}/>;" : ''}if(ruta.startsWith('/configuracion/editor-web'))return <EntradaEditor/>;if(ruta.startsWith('/configuracion?')&&window.__retrasarRetorno)return <p>Cargando sección</p>;return <div><button id="fuera-del-editor" autoFocus>Otra pantalla</button><a id="fila-herramienta-widgets" href="/configuracion/editor-web?pagina=widgets&volver=web">Widgets</a><a id="fila-herramienta-contenido-de-tu-app" href="/configuracion/editor-web?pagina=app&seccion=inicio&volver=web">Contenido</a></div>}
    createRoot(document.getElementById('root')).render(${constructorCompleto ? '<MarcoDePrueba/>' : '<EntradaEditor/>'});`, resolveDir: raiz, loader: 'tsx' },
    absWorkingDir: raiz, bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic', define: { 'process.env': '{}' },
    plugins: [{ name: 'servicios-aislados', setup(b) {
      b.onResolve({ filter: /^\.\.\/estilo-web$/ }, a => !constructorCompleto && a.importer.endsWith('/v2/barra-publicar.tsx') ? {path:'@/components/widgets/estilo-web',namespace:'servicio'} : undefined);
      b.onResolve({ filter: /.*/ }, a => virtual[a.path] ? { path: a.path, namespace: 'servicio' } : undefined);
      b.onLoad({ filter: /.*/, namespace: 'servicio' }, a => ({ contents: virtual[a.path], loader: 'tsx', resolveDir: raiz }));
    } }],
  });
  return r.outputFiles[0].text;
}
