-- V010: corrige o retângulo do rack com rotação (spec, seção 9.4 e R-08).
-- A origem (pos_x, pos_y) é o canto de partida da prateleira e a rotação gira em torno dela
-- (sentido anti-horário, como no editor). Antes, 180 e 270 graus eram tratados como 0 graus.
-- Ângulos que não são múltiplos de 90 graus usam o retângulo sem rotação (limitação conhecida).

CREATE OR REPLACE FUNCTION fn_rack_box(p_x NUMERIC, p_y NUMERIC, p_w NUMERIC, p_d NUMERIC, p_rot NUMERIC)
RETURNS NUMERIC[]
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_quarter INTEGER := ((ROUND(p_rot)::INTEGER % 360) + 360) % 360;
BEGIN
    CASE v_quarter
        WHEN 90 THEN
            RETURN ARRAY[p_x - p_d, p_y, p_x, p_y + p_w];
        WHEN 180 THEN
            RETURN ARRAY[p_x - p_w, p_y - p_d, p_x, p_y];
        WHEN 270 THEN
            RETURN ARRAY[p_x, p_y - p_w, p_x + p_d, p_y];
        ELSE
            RETURN ARRAY[p_x, p_y, p_x + p_w, p_y + p_d];
    END CASE;
END;
$$;
