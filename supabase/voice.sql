-- Voice messages: a third kind of attachment. Stored in Cloudinary as audio (its "video" resource type).
alter table public.dm_messages drop constraint dm_messages_media_kind_check;
alter table public.dm_messages add constraint dm_messages_media_kind_check check (media_kind in ('image', 'video', 'audio'));
