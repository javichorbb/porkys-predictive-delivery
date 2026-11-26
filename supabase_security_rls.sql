-- =====================================================
-- PORKY'S - SEGURIDAD RLS ESTRICTA (SOLO AUTENTICADOS)
-- Ejecutar en Supabase -> SQL Editor
-- =====================================================

DO $$
DECLARE
    tabla TEXT;
BEGIN
    FOREACH tabla IN ARRAY ARRAY[
        'cliente',
        'pedido',
        'detalle_pedido',
        'producto',
        'repartidor',
        'dato_demanda',
        'ejecucion_prediccion',
        'prediccion_demanda',
        'users'
    ]
    LOOP
        -- 1. Activar Row Level Security en la tabla
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tabla);

        -- 2. Revocar permisos anónimos directos y otorgar únicamente a usuarios autenticados
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', tabla);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', tabla);

        -- 3. Eliminar políticas permisivas previas del MVP si existen
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'acceso_mvp_' || tabla, tabla);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'allow_all_' || tabla, tabla);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'solo_autenticados_' || tabla, tabla);

        -- 4. Crear política estricta: solo sesiones autenticadas (auth.role() = 'authenticated')
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (auth.role() = ''authenticated'') WITH CHECK (auth.role() = ''authenticated'')',
            'solo_autenticados_' || tabla,
            tabla
        );
    END LOOP;
END $$;

-- Asegurar permisos en secuencias únicamente para usuarios autenticados
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- Restringir funciones RPC transaccionales únicamente a usuarios autenticados
REVOKE EXECUTE ON FUNCTION public.registrar_pedido(text, text, text, text, jsonb) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.registrar_pedido(text, text, text, text, jsonb) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.guardar_predicciones(text, jsonb) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.guardar_predicciones(text, jsonb) TO authenticated;
