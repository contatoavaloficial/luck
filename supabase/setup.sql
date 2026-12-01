-- LUCK — configuração do armazenamento dos mockups no Supabase.
-- Rode uma vez: painel do Supabase > SQL Editor > New query > cole tudo > Run.

-- 1) Bucket público "mockups": guarda as artes e o arquivo de cada mockup.
--    Público = quem tem o link consegue ver (é o que o cliente precisa).
--    Limite de 10 MB por arquivo e só imagens/JSON, para evitar abuso.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'mockups',
  'mockups',
  true,
  10485760,
  array['image/webp', 'image/png', 'image/jpeg', 'application/json']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- 2) Permite que o site ENVIE arquivos novos para esse bucket.
--    Não há permissão de alterar nem apagar: um link enviado ao cliente
--    continua mostrando exatamente o que foi publicado.
drop policy if exists "LUCK: enviar mockups" on storage.objects;
create policy "LUCK: enviar mockups"
on storage.objects
for insert
to anon
with check (bucket_id = 'mockups');
