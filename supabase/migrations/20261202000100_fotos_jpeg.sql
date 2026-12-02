-- =============================================================================
-- Corazón de Coco — el bucket "fotos" acepta también JPEG
--
-- El panel comprime las fotos en el navegador a WebP. Safari (iPhone) no sabe codificar WebP
-- desde un <canvas> y entrega otro formato, así que en ese caso el panel usa JPEG.
-- El build convierte cualquier foto a AVIF/WebP optimizado; PNG y otros siguen rechazados.
-- =============================================================================

update storage.buckets
   set allowed_mime_types = array['image/webp', 'image/jpeg']
 where id = 'fotos';
