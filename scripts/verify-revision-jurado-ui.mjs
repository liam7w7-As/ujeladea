import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
const require=createRequire(process.env.UJELADEA_UI_PACKAGE_JSON||new URL('../package.json',import.meta.url))
const {chromium}=require('playwright'),expect=require('playwright/test').expect.configure({timeout:20000})
const base=process.env.UJELADEA_DEMO_URL||'http://127.0.0.1:5181'
if(!/^http:\/\/127\.0\.0\.1:/.test(base))throw Error('Solo demo aislada local')
const dir='.local-db/revision-jurado';await mkdir(dir,{recursive:true})
const meta=await(await fetch(base+'/demo/estado')).json()
const auth=await(await fetch(base+'/auth/v1/token?grant_type=password',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'admin@demo.local',password:'DemoLocal2026!'})})).json()
async function api(path,body,session=auth,method='POST'){
 const res=await fetch(base+path,{method,headers:{'content-type':'application/json',authorization:'Bearer '+session.access_token},...(body===undefined?{}:{body:JSON.stringify(body)})}),data=await res.json()
 if(!res.ok)throw Error(data.message||data.error||'Error local');return data
}
const rpc=(n,b,s)=>api('/rest/v1/rpc/'+n,b,s)
async function crear(nombre,n){
 const soc=await api('/rest/v1/sociedades',{nombre:nombre+' '+randomUUID().slice(0,5),iglesia:'Demostración aislada'})
 const sesion=(await rpc('admin_sesion_crear',{p_etapa:meta.etapa,p_sociedad:soc[0].id,p_minutos:60,p_cantidad:6,p_participantes:Array.from({length:n},(_,i)=>({nombre:nombre+' identidad privada '+i}))})).sesion_id
 const alumnos=[]
 for(let i=0;i<n;i++){
  const user=await api('/auth/v1/signup',{})
  const sala=await rpc('examen_sala',{p_sesion:sesion},user)
  const intento=await rpc('examen_registrar',{p_sesion:sesion,p_participante:sala.participantes.find(p=>p.nombre===nombre+' identidad privada '+i).id},user)
  await rpc('admin_examen_autorizar',{p_intento:intento.intento.id,p_justificacion:'Participante ficticio validado'},auth)
  alumnos.push({user,intento:intento.intento.id})
 }
 await api('/rest/v1/sesiones?id=eq.'+sesion,{estado:'activo'},auth,'PATCH')
 for(const {user,intento} of alumnos){
  let estado=await rpc('examen_contacto',{p_intento:intento},user)
  while(estado.pregunta){const q=estado.pregunta;estado=await rpc('examen_responder',{p_intento:intento,p_pregunta:q.id,p_texto:q.tipo==='multiple'?q.opciones[0]:'Respuesta '+nombre+' de prueba, equivalente a la referencia.',p_solicitud:randomUUID()},user)}
 }
 await api('/rest/v1/sesiones?id=eq.'+sesion,{estado:'finalizado'},auth,'PATCH')
 return sesion
}
const jers=await crear('JERS',2),otra=await crear('OTRA',1)
const browser=await chromium.launch({channel:'msedge',headless:true})
try {
 const context=await browser.newContext({viewport:{width:1400,height:900}})
 await context.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort())
 const page=await context.newPage()
 const errores=[],checks=[]
 const ok=mensaje=>{checks.push(mensaje);console.log('OK:',mensaje)}
 page.on('pageerror',error=>errores.push(error.message))
 await page.goto(base+'/demo/entrar?vista=panel')
 await page.waitForURL('**/admin/etapas')
 const ruta=base+'/admin/sesion/'+jers+'/calificar'
 await page.goto(ruta)
 await expect(page.getByRole('heading',{name:'Centro de Evaluación'})).toBeVisible()
 const tarjetas=page.locator('article.calificacion-tarjeta')
 await expect(tarjetas.first()).toBeVisible()
 const inicial=await tarjetas.count()
 const aceptarTodas=page.getByRole('button',{name:/^Aceptar todas las sugerencias/})
 await expect(aceptarTodas).toBeDisabled()
 await expect(page.getByRole('heading',{name:'JERS identidad privada 0'}).first()).toBeVisible()
 await expect(page.getByRole('heading',{name:'JERS identidad privada 1'}).first()).toBeVisible()
 await expect(page.getByText('OTRA identidad privada 0')).toHaveCount(0)
 await expect(tarjetas.first().locator('details')).not.toHaveAttribute('open','')
 await tarjetas.first().getByText('Ver respuesta de referencia').click()
 await expect(tarjetas.first().locator('details')).toHaveAttribute('open','')
 ok('tarjetas con nombre y referencia desplegable solo para la sesión seleccionada')

 let propuestas=0
 await page.route('**/functions/v1/sugerir-calificacion',async route=>{
  const {respuesta_id}=route.request().postDataJSON()
  const fuente=await rpc('admin_examen_contexto',{p_respuesta:respuesta_id})
  const criterios=fuente.rubrica.map((c,i)=>({indice:i+1,puntos:c.puntos,evidencia:'Texto ficticio',justificacion:'Cumple con el criterio.'}))
  propuestas++
  return route.fulfill({json:{respuesta_id,revision:fuente.revision,modelo:'Modelo simulado',requiere_revision:true,disponible_usd:5,criterios,puntaje:fuente.maximo,justificacion:'Propuesta de prueba'}})
 })
 await tarjetas.first().getByRole('button',{name:'Pedir autocalificación',exact:true}).click()
 await expect(tarjetas.first().getByText('Propuesta de prueba')).toBeVisible()
 await expect(tarjetas).toHaveCount(inicial)
 await aceptarTodas.click()
 const aceptarDialogo=page.getByRole('dialog',{name:'Aceptar todas las sugerencias'})
 await expect(aceptarDialogo).toContainText('1 de '+inicial+' notas pendientes')
 await aceptarDialogo.getByRole('button',{name:'Cancelar'}).click()
 const revisar=await rpc('admin_revision_resumen',{p_sesion:jers,p_etapa:meta.etapa})
 if(revisar.preguntas.some(q=>q.revisadas))throw Error('Generar una sugerencia cambió notas')
 await tarjetas.first().getByRole('button',{name:'Aceptar sugerencia'}).click()
 await expect(tarjetas).toHaveCount(inicial-1)
 ok('pedir propuesta no escribe notas y aceptarla guarda solo esa respuesta')

 await tarjetas.first().getByRole('button',{name:'Calificar manualmente'}).click()
 await expect(tarjetas.first().getByRole('button',{name:'Guardar calificación'})).toBeDisabled()
 for(const criterio of await tarjetas.first().getByRole('combobox').all())await criterio.selectOption('0')
 await tarjetas.first().getByRole('button',{name:'Guardar calificación'}).click()
 await expect(tarjetas).toHaveCount(inicial-2)
 ok('se puede asignar cero manualmente sin pedir autocalificación')

 await page.setViewportSize({width:390,height:844})
 await page.getByRole('button',{name:'Pedir autocalificación para todas'}).click()
 const dialogo=page.getByRole('dialog',{name:'Pedir autocalificación'})
 await dialogo.getByRole('button',{name:'Preparar propuestas'}).click()
 await expect(page.getByText('Propuesta de prueba')).toHaveCount(inicial-2)
 await expect(tarjetas).toHaveCount(inicial-2)
 if(propuestas!==inicial-1)throw Error('La solicitud de propuestas repitió respuestas')
 if(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth>globalThis.innerWidth))throw Error('Desbordamiento en móvil')
 ok('prepara todas las propuestas de la sesión en móvil')

 let primeraSolicitud, repetida=false
 await page.route('**/rest/v1/rpc/admin_revision_tarjeta_guardar',async route=>{
  const solicitud=route.request().postDataJSON().p_solicitud
  if(primeraSolicitud){
   if(solicitud===primeraSolicitud)repetida=true
   return route.continue()
  }
  primeraSolicitud=solicitud
  const res=await route.fetch()
  if(!res.ok())return route.fulfill({response:res})
  await route.abort('failed')
 })
 await aceptarTodas.click()
 await expect(aceptarDialogo).toContainText((inicial-2)+' de '+(inicial-2)+' notas pendientes')
 await aceptarDialogo.getByRole('button',{name:'Confirmar y guardar'}).click()
 await expect(tarjetas).toHaveCount(1)
 await expect(page.getByRole('status')).toContainText('Sugerencias confirmadas: '+(inicial-3)+' de '+(inicial-2))
 await aceptarTodas.click()
 await aceptarDialogo.getByRole('button',{name:'Confirmar y guardar'}).click()
 await expect(page.getByRole('heading',{name:'Todo calificado'})).toBeVisible()
 if(!repetida || propuestas!==inicial-1)throw Error('El reintento no reutilizó el guardado o volvió a pedir propuestas')
 const final=await rpc('admin_revision_resumen',{p_sesion:jers,p_etapa:meta.etapa})
 if(final.preguntas.reduce((total,q)=>total+q.revisadas,0)!==inicial)throw Error('Las notas de la sesión no se confirmaron')
 const ajena=await rpc('admin_revision_resumen',{p_sesion:otra,p_etapa:meta.etapa})
 if(ajena.preguntas.some(q=>q.revisadas))throw Error('Se alteraron notas de otra sociedad')
 ok('acepta todas las propuestas, recupera un acuse perdido y conserva las otras sociedades')
 if(errores.length)throw Error(errores.join(' | '))
 await writeFile(dir+'/verificacion-ui.json',JSON.stringify({checks,errores,solicitudesSimuladas:propuestas},null,2))
} finally {await browser.close()}
