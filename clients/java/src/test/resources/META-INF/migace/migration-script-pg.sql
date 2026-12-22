-- @migace script format=1
-- @migace stored-fingerprint
select 'stored'
-- @migace statement
select 1
-- @migace statement
select 2
-- @migace finally
-- @migace statement
select 'cleaned up'
