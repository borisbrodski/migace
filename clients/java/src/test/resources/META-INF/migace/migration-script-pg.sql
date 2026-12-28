-- @migace script format=3
-- @migace stored-fingerprint select 'stored'
select 1
;
select 2
;
-- @migace finally
select 'cleaned up'
;
