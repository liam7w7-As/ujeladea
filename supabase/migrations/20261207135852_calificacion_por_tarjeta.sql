BEGIN;

CREATE FUNCTION app_private.admin_revision_tarjeta_guardar(
  p_sesion uuid,p_etapa uuid,p_respuesta uuid,p_instancia uuid,p_revision integer,
  p_puntos jsonb,p_comentario text,p_solicitud uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  sala public.sesiones;
  respuesta public.respuestas;
  revision app_private.revision_jurado;
BEGIN
  sala:=app_private.revision_sesion(p_sesion,p_etapa);
  IF sala.estado<>'finalizado' OR p_instancia IS NULL OR p_solicitud IS NULL THEN
    RAISE EXCEPTION 'Selecciona una respuesta de una sesión finalizada.' USING ERRCODE='42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('revision:'||p_respuesta::text,0));
  SELECT r.* INTO respuesta FROM public.respuestas r
    JOIN public.intentos i ON i.id=r.intento_id
    JOIN public.participantes p ON p.id=r.participante_id
    JOIN public.intento_preguntas q ON q.id=r.intento_pregunta_id
    WHERE r.id=p_respuesta AND i.sesion_id=p_sesion AND i.etapa_id=p_etapa
      AND p.excluido_resultados_at IS NULL AND q.tipo<>'multiple';
  IF NOT FOUND THEN RAISE EXCEPTION 'La respuesta no está disponible en esta sesión.' USING ERRCODE='42501'; END IF;
  SELECT * INTO revision FROM app_private.revision_jurado WHERE respuesta_id=p_respuesta;

  IF revision.ultima_solicitud IS DISTINCT FROM p_solicitud OR revision.ultimo_actor IS DISTINCT FROM auth.uid() THEN
    IF p_revision IS DISTINCT FROM respuesta.revision_calificacion
        OR (respuesta.calificado_por<>'pendiente_ia' AND respuesta.puntaje_obtenido IS NOT NULL) THEN
      RAISE EXCEPTION 'La calificación cambió. Actualiza la lista para continuar.' USING ERRCODE='40001';
    END IF;
    IF revision.reserva_hasta>=clock_timestamp() AND revision.actor IS NOT NULL
        AND (revision.actor IS DISTINCT FROM auth.uid() OR revision.instancia IS DISTINCT FROM p_instancia) THEN
      RAISE EXCEPTION 'Otra pantalla está revisando esta respuesta.' USING ERRCODE='55P03';
    END IF;
    INSERT INTO app_private.revision_jurado(respuesta_id,actor,instancia,reserva_hasta,base_revision)
      VALUES(p_respuesta,auth.uid(),p_instancia,clock_timestamp()+interval '90 seconds',p_revision)
    ON CONFLICT(respuesta_id) DO UPDATE SET actor=EXCLUDED.actor,instancia=EXCLUDED.instancia,
      reserva_hasta=EXCLUDED.reserva_hasta;
  END IF;

  RETURN app_private.admin_revision_guardar(p_sesion,p_etapa,p_respuesta,p_instancia,p_revision,p_puntos,p_comentario,p_solicitud);
END;
$$;

CREATE FUNCTION public.admin_revision_tarjeta_guardar(
  p_sesion uuid,p_etapa uuid,p_respuesta uuid,p_instancia uuid,p_revision integer,
  p_puntos jsonb,p_comentario text,p_solicitud uuid
) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT app_private.admin_revision_tarjeta_guardar($1,$2,$3,$4,$5,$6,$7,$8)
$$;

REVOKE ALL ON FUNCTION public.admin_revision_tarjeta_guardar(uuid,uuid,uuid,uuid,integer,jsonb,text,uuid),
  app_private.admin_revision_tarjeta_guardar(uuid,uuid,uuid,uuid,integer,jsonb,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_revision_tarjeta_guardar(uuid,uuid,uuid,uuid,integer,jsonb,text,uuid),
  app_private.admin_revision_tarjeta_guardar(uuid,uuid,uuid,uuid,integer,jsonb,text,uuid) TO authenticated;

COMMIT;
