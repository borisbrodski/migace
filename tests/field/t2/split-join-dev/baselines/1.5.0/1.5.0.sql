--
-- PostgreSQL database dump
--


-- Dumped from database version 17.12 (Debian 17.12-0+deb13u1)
-- Dumped by pg_dump version 17.12 (Debian 17.12-0+deb13u1)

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

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: order_status; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_status (
    id bigint NOT NULL,
    code character varying(20) NOT NULL,
    label character varying(50) NOT NULL
);


--
-- Name: orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orders (
    id bigint NOT NULL,
    customer_id bigint NOT NULL,
    status character varying(20) NOT NULL,
    created_at timestamp without time zone NOT NULL,
    total_cents bigint NOT NULL,
    status_id bigint NOT NULL,
    ship_by date,
    currency character varying(3) DEFAULT 'EUR'::character varying NOT NULL
);


--
-- Name: cancel_open_orders(interval); Type: PROCEDURE; Schema: public; Owner: -
--

CREATE PROCEDURE public.cancel_open_orders(IN older_than interval)
    LANGUAGE sql
    BEGIN ATOMIC
 UPDATE public.orders SET status_id = ( SELECT order_status.id
            FROM public.order_status
           WHERE ((order_status.code)::text = 'CANCELLED'::text))
   WHERE ((orders.status_id = ( SELECT order_status.id
            FROM public.order_status
           WHERE ((order_status.code)::text = 'OPEN'::text))) AND (orders.created_at < (now() - cancel_open_orders.older_than)));
END;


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


--
-- Name: book; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.book (
    id bigint NOT NULL,
    title character varying(200) NOT NULL,
    author character varying(200) NOT NULL,
    price_cents integer NOT NULL,
    stock integer NOT NULL,
    CONSTRAINT ck_book_price CHECK ((price_cents >= 0))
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
    email character varying(255),
    created_at timestamp without time zone NOT NULL,
    loyalty_level character varying(10) NOT NULL,
    notes character varying(500)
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
    outcome text NOT NULL,
    fingerprint text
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
    price_cents integer NOT NULL,
    CONSTRAINT ck_order_item_price CHECK ((price_cents > 0))
);


--
-- Name: review; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.review (
    id bigint NOT NULL,
    book_id bigint NOT NULL,
    customer_id bigint NOT NULL,
    stars integer NOT NULL,
    review_text character varying(2000),
    created_at timestamp without time zone NOT NULL,
    CONSTRAINT review_stars_check CHECK (((stars >= 1) AND (stars <= 5)))
);


--
-- Name: v_order_totals; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_order_totals AS
 SELECT customer_id,
    count(*) AS orders,
    sum(total_cents) AS total_cents,
    max(created_at) AS last_order_at
   FROM public.orders o
  GROUP BY customer_id;


--
-- Name: v_top_customers; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_top_customers AS
 SELECT t.customer_id,
    c.name,
    t.total_cents
   FROM (public.v_order_totals t
     JOIN public.customer c ON ((c.id = t.customer_id)))
  WHERE (t.total_cents >= (100000)::numeric);


--
-- Name: VIEW v_top_customers; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.v_top_customers IS 'Customers whose orders add up to 1000 or more';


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
-- Name: order_status order_status_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_status
    ADD CONSTRAINT order_status_pkey PRIMARY KEY (id);


--
-- Name: orders orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);


--
-- Name: review review_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review
    ADD CONSTRAINT review_pkey PRIMARY KEY (id);


--
-- Name: order_status uq_order_status_code; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_status
    ADD CONSTRAINT uq_order_status_code UNIQUE (code);


--
-- Name: ix_book_title_lower; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_book_title_lower ON public.book USING btree (lower((title)::text));


--
-- Name: ix_customer_notes; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_customer_notes ON public.customer USING btree (notes);


--
-- Name: ix_orders_currency; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_orders_currency ON public.orders USING btree (currency);


--
-- Name: ix_orders_customer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_orders_customer ON public.orders USING btree (customer_id);


--
-- Name: ix_review_book; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_review_book ON public.review USING btree (book_id);


--
-- Name: mig_part_run_step; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mig_part_run_step ON public.mig_part_run USING btree (snippet_uid, part, step);


--
-- Name: order_item trg_order_item_total; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_order_item_total AFTER INSERT OR DELETE OR UPDATE ON public.order_item FOR EACH ROW EXECUTE FUNCTION public.refresh_order_total();


--
-- Name: orders fk_orders_status; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT fk_orders_status FOREIGN KEY (status_id) REFERENCES public.order_status(id);


--
-- Name: review fk_review_book; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review
    ADD CONSTRAINT fk_review_book FOREIGN KEY (book_id) REFERENCES public.book(id);


--
-- Name: review fk_review_customer; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review
    ADD CONSTRAINT fk_review_customer FOREIGN KEY (customer_id) REFERENCES public.customer(id);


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


