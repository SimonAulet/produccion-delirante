ALTER TABLE portal_mayorista_configuracion
ADD COLUMN registro TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(registro));
