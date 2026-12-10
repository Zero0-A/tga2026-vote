-- 在 WorkBuddy 项目的 PostgreSQL 中，以投票表所有者身份于截止前执行整个文件。
-- votes 应为前端写入的公开表。若表名或字段不符，迁移会失败并回滚。
BEGIN;
SET LOCAL lock_timeout = '5s';

SELECT category_id, nominee_id, voter_id, device FROM public.votes LIMIT 0;

CREATE OR REPLACE FUNCTION public.enforce_tga2026_vote_deadline()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF clock_timestamp() >= TIMESTAMPTZ '2026-12-10 21:00:00+08:00' THEN
    RAISE EXCEPTION USING ERRCODE = 'PVT01', MESSAGE = '投票已截止';
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS tga2026_vote_deadline_insert ON public.votes;
CREATE TRIGGER tga2026_vote_deadline_insert
  BEFORE INSERT ON public.votes
  FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_tga2026_vote_deadline();

-- 普通投票请求即使提前开启事务，提交时也须通过截止检查。
DROP TRIGGER IF EXISTS tga2026_vote_deadline_commit ON public.votes;
CREATE CONSTRAINT TRIGGER tga2026_vote_deadline_commit
  AFTER INSERT ON public.votes
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.enforce_tga2026_vote_deadline();
COMMIT;

-- 部署后只读核验：两行 tgenabled 均应为 O，commit 的 tginitdeferred 应为 true。
-- SELECT tgname, tgenabled, tginitdeferred FROM pg_catalog.pg_trigger
-- WHERE tgrelid = 'public.votes'::regclass
--   AND tgname IN ('tga2026_vote_deadline_insert', 'tga2026_vote_deadline_commit');
-- 截止后以表所有者执行下面的零行 INSERT，应返回 PVT01；这条语句不会新增选票。
-- INSERT INTO public.votes (category_id, nominee_id, voter_id, device)
-- SELECT category_id, nominee_id, voter_id, device FROM public.votes WHERE false;
