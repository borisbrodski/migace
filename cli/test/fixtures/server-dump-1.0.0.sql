--
-- PostgreSQL database dump
--

\restrict 40FASIZHVsKAZb3h0avbvsUWW0Lmhljcc04EbjAfaSAhztejwJEwrU5EtB6IYnj

-- Dumped from database version 18.7 (Ubuntu 18.7-1.pgdg22.04+5)
-- Dumped by pg_dump version 18.7 (Ubuntu 18.7-1.pgdg22.04+5)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: refresh_order_total(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.refresh_order_total() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  update orders o
  set total_cents = (select coalesce(sum(i.quantity * i.price_cents), 0)
                     from order_item i
                     where i.order_id = o.id)
  where o.id = coalesce(new.order_id, old.order_id);
  return null;
end $$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: book; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.book (
    id bigint NOT NULL,
    title character varying(200) NOT NULL,
    author character varying(200) NOT NULL,
    price_cents integer NOT NULL,
    stock integer NOT NULL
);


--
-- Name: bookshop_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.bookshop_seq
    START WITH 1
    INCREMENT BY 50
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: customer; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.customer (
    id bigint NOT NULL,
    name character varying(100) NOT NULL,
    mail character varying(255),
    created_at timestamp without time zone NOT NULL
);


--
-- Name: mig_batch; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mig_batch (
    snippet_uid text NOT NULL,
    part text NOT NULL,
    last_key text,
    portions integer NOT NULL,
    rows_changed bigint NOT NULL,
    started_at timestamp with time zone NOT NULL,
    ended_at timestamp with time zone
);


--
-- Name: mig_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mig_log (
    id bigint NOT NULL,
    run_id bigint,
    at timestamp with time zone NOT NULL,
    event text NOT NULL,
    snippet_name text,
    part text,
    step integer,
    message text
);


--
-- Name: mig_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.mig_log ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.mig_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: mig_meta; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mig_meta (
    key text NOT NULL,
    value text NOT NULL
);


--
-- Name: mig_object; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mig_object (
    kind text NOT NULL,
    identity text NOT NULL,
    checksum text,
    run_id bigint,
    installed_at timestamp with time zone,
    saved_grants text
);


--
-- Name: mig_part_run; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mig_part_run (
    id bigint NOT NULL,
    run_id bigint NOT NULL,
    snippet_uid text NOT NULL,
    snippet_name text NOT NULL,
    part text NOT NULL,
    step integer NOT NULL,
    steps integer NOT NULL,
    state text NOT NULL,
    sql text,
    checksum text NOT NULL,
    started_at timestamp with time zone NOT NULL,
    ended_at timestamp with time zone,
    error_code text,
    error_message text,
    error_detail text,
    error_context text,
    rows_changed bigint
);


--
-- Name: mig_part_run_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.mig_part_run ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.mig_part_run_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: mig_run; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mig_run (
    id bigint NOT NULL,
    started_at timestamp with time zone NOT NULL,
    ended_at timestamp with time zone,
    outcome text NOT NULL
);


--
-- Name: mig_run_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.mig_run ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.mig_run_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: mig_snippet; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mig_snippet (
    uid text NOT NULL,
    name text NOT NULL,
    state text NOT NULL,
    updated_at timestamp with time zone NOT NULL
);


--
-- Name: order_item; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_item (
    id bigint NOT NULL,
    order_id bigint NOT NULL,
    book_id bigint NOT NULL,
    quantity integer NOT NULL,
    price_cents integer NOT NULL
);


--
-- Name: orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orders (
    id bigint NOT NULL,
    customer_id bigint NOT NULL,
    status character varying(20) NOT NULL,
    created_at timestamp without time zone NOT NULL,
    total_cents integer NOT NULL
);


--
-- Name: v_order_totals; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_order_totals AS
 SELECT customer_id,
    count(*) AS orders,
    sum(total_cents) AS total_cents
   FROM public.orders o
  GROUP BY customer_id;


--
-- Data for Name: book; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.book VALUES (1, 'The Trial', 'Franz Kafka', 990, 3);
INSERT INTO public.book VALUES (2, 'Middlemarch', 'George Eliot', 1450, 0);
INSERT INTO public.book VALUES (3, 'The Leopard', 'Giuseppe Tomasi di Lampedusa', 1290, 7);


--
-- Data for Name: customer; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.customer VALUES (1, 'Maria', 'maria@example.org', '2025-11-03 09:15:00');
INSERT INTO public.customer VALUES (2, 'Jo', NULL, '2025-12-20 17:40:00');
INSERT INTO public.customer VALUES (3, 'Harbour Books', 'orders@harbour.example', '2026-01-05 08:00:00');


--
-- Data for Name: mig_batch; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: mig_log; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: mig_meta; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.mig_meta VALUES ('format', '3');
INSERT INTO public.mig_meta VALUES ('install', 'done');


--
-- Data for Name: mig_object; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: mig_part_run; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: mig_run; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: mig_snippet; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: order_item; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.order_item VALUES (1, 1, 1, 1, 990);
INSERT INTO public.order_item VALUES (2, 2, 1, 1, 990);
INSERT INTO public.order_item VALUES (3, 4, 2, 1, 1450);
INSERT INTO public.order_item VALUES (4, 4, 3, 1, 1290);
INSERT INTO public.order_item VALUES (5, 3, 2, 0, 1450);


--
-- Data for Name: orders; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.orders VALUES (1, 1, 'SHIPPED', '2026-01-10 10:00:00', 990);
INSERT INTO public.orders VALUES (2, 1, 'shipped ', '2026-02-01 09:00:00', 990);
INSERT INTO public.orders VALUES (4, 3, 'Paid', '2026-02-03 11:30:00', 2740);
INSERT INTO public.orders VALUES (3, 2, 'no idea', '2026-02-02 09:00:00', 0);


--
-- Name: bookshop_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.bookshop_seq', 1, false);


--
-- Name: mig_log_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.mig_log_id_seq', 2, true);


--
-- Name: mig_part_run_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.mig_part_run_id_seq', 1, false);


--
-- Name: mig_run_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.mig_run_id_seq', 1, true);


--
-- Name: book book_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.book
    ADD CONSTRAINT book_pkey PRIMARY KEY (id);


--
-- Name: customer customer_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer
    ADD CONSTRAINT customer_pkey PRIMARY KEY (id);


--
-- Name: mig_batch mig_batch_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mig_batch
    ADD CONSTRAINT mig_batch_pkey PRIMARY KEY (snippet_uid, part);


--
-- Name: mig_log mig_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mig_log
    ADD CONSTRAINT mig_log_pkey PRIMARY KEY (id);


--
-- Name: mig_meta mig_meta_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mig_meta
    ADD CONSTRAINT mig_meta_pkey PRIMARY KEY (key);


--
-- Name: mig_object mig_object_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mig_object
    ADD CONSTRAINT mig_object_pkey PRIMARY KEY (kind, identity);


--
-- Name: mig_part_run mig_part_run_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mig_part_run
    ADD CONSTRAINT mig_part_run_pkey PRIMARY KEY (id);


--
-- Name: mig_run mig_run_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mig_run
    ADD CONSTRAINT mig_run_pkey PRIMARY KEY (id);


--
-- Name: mig_snippet mig_snippet_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mig_snippet
    ADD CONSTRAINT mig_snippet_pkey PRIMARY KEY (uid);


--
-- Name: order_item order_item_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_pkey PRIMARY KEY (id);


--
-- Name: orders orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);


--
-- Name: mig_part_run_step; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mig_part_run_step ON public.mig_part_run USING btree (snippet_uid, part, step);


--
-- Name: order_item trg_order_item_total; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_order_item_total AFTER INSERT OR DELETE OR UPDATE ON public.order_item FOR EACH ROW EXECUTE FUNCTION public.refresh_order_total();


--
-- Name: order_item order_item_book_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_book_id_fkey FOREIGN KEY (book_id) REFERENCES public.book(id);


--
-- Name: order_item order_item_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);


--
-- Name: orders orders_customer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id);


--
-- PostgreSQL database dump complete
--

\unrestrict 40FASIZHVsKAZb3h0avbvsUWW0Lmhljcc04EbjAfaSAhztejwJEwrU5EtB6IYnj

