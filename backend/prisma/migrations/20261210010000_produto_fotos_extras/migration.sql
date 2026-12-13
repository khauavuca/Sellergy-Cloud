-- Galeria do produto: fotos alem da principal (imagemUrl).
ALTER TABLE "produtos" ADD COLUMN "fotosExtras" TEXT[] DEFAULT ARRAY[]::TEXT[];
