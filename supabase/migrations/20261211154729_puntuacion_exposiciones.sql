BEGIN;

CREATE TABLE app_private.puntuacion_exposiciones (
  sociedad_id uuid PRIMARY KEY REFERENCES public.sociedades(id) ON DELETE RESTRICT,
  nota numeric NOT NULL CHECK (nota >= 0 AND nota < 'Infinity'::numeric)
);
ALTER TABLE app_private.puntuacion_exposiciones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.puntuacion_exposiciones FROM PUBLIC,anon,authenticated;

CREATE FUNCTION app_private.admin_exposiciones() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT app_private.es_admin() THEN RAISE EXCEPTION 'Solo administradores' USING ERRCODE='42501'; END IF;
  RETURN (SELECT coalesce(jsonb_object_agg(sociedad_id,nota),'{}'::jsonb) FROM app_private.puntuacion_exposiciones);
END;
$$;

CREATE FUNCTION app_private.admin_exposicion_guardar(p_sociedad uuid,p_nota numeric,p_anterior numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE anterior numeric;
BEGIN
  IF NOT app_private.es_admin() THEN RAISE EXCEPTION 'Solo administradores' USING ERRCODE='42501'; END IF;
  IF p_nota IS NOT NULL AND NOT (p_nota >= 0 AND p_nota < 'Infinity'::numeric) THEN
    RAISE EXCEPTION 'Escribe una puntuación válida y mayor o igual a cero.';
  END IF;
  PERFORM 1 FROM public.sociedades so WHERE so.id=p_sociedad AND EXISTS (
    SELECT 1 FROM public.sesiones s JOIN public.etapas e ON e.id=s.etapa_id
    WHERE s.sociedad_id=so.id AND s.eliminada_at IS NULL AND e.codigo IN ('2026-01-hebreos','2026-02-efesios')
  ) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La sociedad no participa en estas etapas.' USING ERRCODE='42501'; END IF;
  SELECT nota INTO anterior FROM app_private.puntuacion_exposiciones WHERE sociedad_id=p_sociedad;
  IF anterior IS DISTINCT FROM p_nota THEN
    IF anterior IS DISTINCT FROM p_anterior THEN
      RAISE EXCEPTION 'La puntuación cambió en otra pantalla. Actualiza la página antes de guardarla.' USING ERRCODE='40001';
    END IF;
    IF p_nota IS NULL THEN
      DELETE FROM app_private.puntuacion_exposiciones WHERE sociedad_id=p_sociedad;
    ELSE
      INSERT INTO app_private.puntuacion_exposiciones(sociedad_id,nota) VALUES(p_sociedad,p_nota)
      ON CONFLICT(sociedad_id) DO UPDATE SET nota=EXCLUDED.nota;
    END IF;
    INSERT INTO app_private.auditoria_premiacion(actor,tipo,detalle)
      VALUES(auth.uid(),'exposicion',jsonb_build_object('sociedad',p_sociedad,'anterior',anterior,'nota',p_nota));
  END IF;
  RETURN jsonb_build_object('nota',p_nota);
END;
$$;

CREATE FUNCTION public.admin_exposiciones() RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT app_private.admin_exposiciones() $$;
CREATE FUNCTION public.admin_exposicion_guardar(p_sociedad uuid,p_nota numeric,p_anterior numeric) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT app_private.admin_exposicion_guardar($1,$2,$3) $$;

REVOKE ALL ON FUNCTION public.admin_exposiciones(),app_private.admin_exposiciones(),
  public.admin_exposicion_guardar(uuid,numeric,numeric),app_private.admin_exposicion_guardar(uuid,numeric,numeric) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_exposiciones(),app_private.admin_exposiciones(),
  public.admin_exposicion_guardar(uuid,numeric,numeric),app_private.admin_exposicion_guardar(uuid,numeric,numeric) TO authenticated;

COMMIT;
