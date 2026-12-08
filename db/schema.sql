DROP VIEW  IF EXISTS v_screening_stats;
DROP TABLE IF EXISTS reviews        CASCADE;
DROP TABLE IF EXISTS audit_log      CASCADE;
DROP TABLE IF EXISTS customer_sessions CASCADE;
DROP TABLE IF EXISTS staff_sessions CASCADE;
DROP TABLE IF EXISTS staff_users    CASCADE;
DROP TABLE IF EXISTS tickets      CASCADE;
DROP TABLE IF EXISTS bookings     CASCADE;
DROP TABLE IF EXISTS customers    CASCADE;
DROP TABLE IF EXISTS screenings   CASCADE;
DROP TABLE IF EXISTS seats        CASCADE;
DROP TABLE IF EXISTS discounts    CASCADE;
DROP TABLE IF EXISTS seat_types   CASCADE;
DROP TABLE IF EXISTS halls        CASCADE;
DROP TABLE IF EXISTS movie_genres CASCADE;
DROP TABLE IF EXISTS movies       CASCADE;
DROP TABLE IF EXISTS genres       CASCADE;
DROP FUNCTION IF EXISTS check_ticket_seat_in_hall() CASCADE;
DROP FUNCTION IF EXISTS set_screening_end() CASCADE;
DROP FUNCTION IF EXISTS refresh_screening_ends() CASCADE;
DROP FUNCTION IF EXISTS drop_sessions_of_inactive() CASCADE;
DROP FUNCTION IF EXISTS check_review_booking() CASCADE;
DROP FUNCTION IF EXISTS cancel_unpaid_bookings(integer) CASCADE;

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE genres (
  id   INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name VARCHAR(50) NOT NULL UNIQUE
);

CREATE TABLE movies (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title        VARCHAR(200) NOT NULL,
  original_title VARCHAR(200),
  description  TEXT         NOT NULL,
  director     VARCHAR(100) NOT NULL,
  release_year SMALLINT     NOT NULL CHECK (release_year BETWEEN 1895 AND 2100),
  duration_min SMALLINT     NOT NULL CHECK (duration_min > 0),
  age_rating   VARCHAR(3)   NOT NULL CHECK (age_rating IN ('0+', '6+', '12+', '16+', '18+')),
  poster_key   VARCHAR(120) CHECK (poster_key ~ '^[a-z0-9][a-z0-9-]*\.(jpg|png|webp)$')
);

CREATE TABLE movie_genres (
  movie_id INTEGER NOT NULL REFERENCES movies (id) ON DELETE CASCADE,
  genre_id INTEGER NOT NULL REFERENCES genres (id) ON DELETE CASCADE,
  PRIMARY KEY (movie_id, genre_id)
);

CREATE TABLE halls (
  id   INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name VARCHAR(50) NOT NULL UNIQUE
);

CREATE TABLE seat_types (
  code             VARCHAR(20)  PRIMARY KEY,
  name             VARCHAR(50)  NOT NULL,
  price_multiplier NUMERIC(4,2) NOT NULL CHECK (price_multiplier > 0)
);

CREATE TABLE discounts (
  code           VARCHAR(20)  PRIMARY KEY,
  rule_type      VARCHAR(10)  NOT NULL UNIQUE CHECK (rule_type IN ('student', 'morning', 'group')),
  name           VARCHAR(60)  NOT NULL,
  description    VARCHAR(200) NOT NULL,
  percent        NUMERIC(5,2) NOT NULL CHECK (percent > 0 AND percent < 100),
  max_start_hour SMALLINT     CHECK (max_start_hour BETWEEN 1 AND 23),
  min_seats      SMALLINT     CHECK (min_seats BETWEEN 2 AND 8),
  is_active      BOOLEAN      NOT NULL DEFAULT TRUE,
  CHECK ((rule_type = 'morning') = (max_start_hour IS NOT NULL)),
  CHECK ((rule_type = 'group')   = (min_seats IS NOT NULL))
);

CREATE TABLE seats (
  id        INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  hall_id   INTEGER     NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  row_num   SMALLINT    NOT NULL CHECK (row_num > 0),
  seat_num  SMALLINT    NOT NULL CHECK (seat_num > 0),
  seat_type VARCHAR(20) NOT NULL DEFAULT 'standard' REFERENCES seat_types (code),
  UNIQUE (hall_id, row_num, seat_num)
);

CREATE TABLE screenings (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  movie_id   INTEGER       NOT NULL REFERENCES movies (id) ON DELETE CASCADE,
  hall_id    INTEGER       NOT NULL REFERENCES halls (id) ON DELETE RESTRICT,
  starts_at  TIMESTAMP(0)  NOT NULL,
  ends_at    TIMESTAMP(0)  NOT NULL,
  format     VARCHAR(2)    NOT NULL DEFAULT '2D' CHECK (format IN ('2D', '3D')),
  base_price NUMERIC(8,2)  NOT NULL CHECK (base_price > 0),
  CHECK (ends_at > starts_at),
  CONSTRAINT ex_screenings_hall_time
    EXCLUDE USING gist (hall_id WITH =, tsrange(starts_at, ends_at) WITH &&)
);

CREATE FUNCTION set_screening_end() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.ends_at := NEW.starts_at
    + make_interval(mins => (SELECT duration_min FROM movies WHERE id = NEW.movie_id) + 20);
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_screenings_end
BEFORE INSERT OR UPDATE OF starts_at, movie_id ON screenings
FOR EACH ROW EXECUTE FUNCTION set_screening_end();

CREATE FUNCTION refresh_screening_ends() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE screenings
     SET ends_at = starts_at + make_interval(mins => NEW.duration_min + 20)
   WHERE movie_id = NEW.id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_movies_duration
AFTER UPDATE OF duration_min ON movies
FOR EACH ROW
WHEN (OLD.duration_min IS DISTINCT FROM NEW.duration_min)
EXECUTE FUNCTION refresh_screening_ends();

CREATE INDEX idx_screenings_movie ON screenings (movie_id, starts_at);
CREATE INDEX idx_screenings_time  ON screenings (starts_at);

CREATE TABLE customers (
  id              INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  full_name       VARCHAR(100) NOT NULL,
  email           VARCHAR(254) NOT NULL UNIQUE CHECK (email = lower(email)),
  phone           VARCHAR(20),
  created_at      TIMESTAMP(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  password_hash   TEXT,
  registered_at   TIMESTAMP(0),
  last_login_at   TIMESTAMP(0),
  failed_attempts SMALLINT NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until    TIMESTAMP(0),
  CHECK ((password_hash IS NULL) = (registered_at IS NULL))
);

CREATE TABLE bookings (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code         CHAR(9)      NOT NULL UNIQUE,
  screening_id INTEGER      NOT NULL REFERENCES screenings (id) ON DELETE CASCADE,
  customer_id  INTEGER      NOT NULL REFERENCES customers (id) ON DELETE RESTRICT,
  status       VARCHAR(10)  NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'paid', 'cancelled')),
  created_at   TIMESTAMP(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  UNIQUE (id, screening_id)
);

CREATE INDEX idx_bookings_customer  ON bookings (customer_id);
CREATE INDEX idx_bookings_screening ON bookings (screening_id);

CREATE TABLE tickets (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id   INTEGER      NOT NULL,
  screening_id INTEGER      NOT NULL,
  seat_id      INTEGER      NOT NULL REFERENCES seats (id) ON DELETE RESTRICT,
  full_price   NUMERIC(8,2) NOT NULL CHECK (full_price > 0),
  price        NUMERIC(8,2) NOT NULL CHECK (price > 0),
  discount_code VARCHAR(20) REFERENCES discounts (code) ON UPDATE CASCADE ON DELETE RESTRICT,
  CHECK (price <= full_price),
  CONSTRAINT fk_tickets_booking FOREIGN KEY (booking_id, screening_id)
    REFERENCES bookings (id, screening_id) ON DELETE CASCADE,
  CONSTRAINT uq_tickets_screening_seat UNIQUE (screening_id, seat_id)
);

CREATE INDEX idx_tickets_booking ON tickets (booking_id);

CREATE FUNCTION check_ticket_seat_in_hall() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT hall_id FROM seats WHERE id = NEW.seat_id)
     IS DISTINCT FROM
     (SELECT hall_id FROM screenings WHERE id = NEW.screening_id) THEN
    RAISE EXCEPTION 'Місце % не належить залу сеансу %', NEW.seat_id, NEW.screening_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_tickets_seat_in_hall
BEFORE INSERT OR UPDATE OF seat_id, screening_id ON tickets
FOR EACH ROW EXECUTE FUNCTION check_ticket_seat_in_hall();

CREATE VIEW v_screening_stats AS
SELECT s.id        AS screening_id,
       s.movie_id,
       s.hall_id,
       s.starts_at,
       s.format,
       hc.capacity,
       COUNT(t.id) AS sold,
       COALESCE(SUM(t.price) FILTER (WHERE b.status = 'paid'),   0) AS revenue_paid,
       COALESCE(SUM(t.price) FILTER (WHERE b.status = 'booked'), 0) AS revenue_booked
  FROM screenings s
  JOIN (SELECT hall_id, COUNT(*) AS capacity FROM seats GROUP BY hall_id) hc
    ON hc.hall_id = s.hall_id
  LEFT JOIN tickets  t ON t.screening_id = s.id
  LEFT JOIN bookings b ON b.id = t.booking_id
 GROUP BY s.id, hc.capacity;

CREATE TABLE staff_users (
  id              INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  full_name       VARCHAR(100) NOT NULL,
  email           VARCHAR(254) NOT NULL,
  password_hash   TEXT         NOT NULL,
  role            VARCHAR(10)  NOT NULL CHECK (role IN ('admin', 'manager', 'cashier')),
  is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
  failed_attempts SMALLINT     NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until    TIMESTAMP(0),
  last_login_at   TIMESTAMP(0),
  created_at      TIMESTAMP(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);

CREATE UNIQUE INDEX uq_staff_email ON staff_users (lower(email));

CREATE TABLE staff_sessions (
  token_hash   CHAR(64)     PRIMARY KEY,
  user_id      INTEGER      NOT NULL REFERENCES staff_users (id) ON DELETE CASCADE,
  created_at   TIMESTAMP(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  expires_at   TIMESTAMP(0) NOT NULL,
  user_agent   VARCHAR(300),
  CHECK (expires_at > created_at)
);

CREATE INDEX idx_staff_sessions_user ON staff_sessions (user_id);

CREATE FUNCTION drop_sessions_of_inactive() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM staff_sessions WHERE user_id = NEW.id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_staff_deactivated
AFTER UPDATE OF is_active ON staff_users
FOR EACH ROW
WHEN (OLD.is_active AND NOT NEW.is_active)
EXECUTE FUNCTION drop_sessions_of_inactive();

CREATE TABLE audit_log (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    INTEGER      REFERENCES staff_users (id) ON DELETE SET NULL,
  action     VARCHAR(40)  NOT NULL,
  entity     VARCHAR(30),
  entity_id  INTEGER,
  details    JSONB        NOT NULL DEFAULT '{}',
  created_at TIMESTAMP(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);

CREATE INDEX idx_audit_created ON audit_log (created_at DESC);
CREATE INDEX idx_audit_user    ON audit_log (user_id, created_at DESC);

CREATE FUNCTION cancel_unpaid_bookings(minutes_before INTEGER DEFAULT 30)
RETURNS TABLE (cancelled_id INTEGER, cancelled_code CHAR(9))
LANGUAGE plpgsql AS $$
BEGIN
  RETURN QUERY
  WITH expired AS (
    UPDATE bookings b
       SET status = 'cancelled'
      FROM screenings s
     WHERE s.id = b.screening_id
       AND b.status = 'booked'
       AND s.starts_at <= LOCALTIMESTAMP + make_interval(mins => minutes_before)
    RETURNING b.id, b.code
  ),
  freed AS (
    DELETE FROM tickets t
     USING expired e
     WHERE t.booking_id = e.id
  )
  SELECT e.id, e.code FROM expired e;
END;
$$;

CREATE TABLE reviews (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  movie_id    INTEGER      NOT NULL REFERENCES movies (id) ON DELETE CASCADE,
  customer_id INTEGER      NOT NULL REFERENCES customers (id) ON DELETE CASCADE,
  booking_id  INTEGER      NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  rating      SMALLINT     NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment     TEXT         CHECK (char_length(comment) <= 1000),
  is_hidden   BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMP(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  updated_at  TIMESTAMP(0),
  UNIQUE (movie_id, customer_id)
);

CREATE INDEX idx_reviews_movie ON reviews (movie_id) WHERE NOT is_hidden;

CREATE FUNCTION check_review_booking() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM bookings b
      JOIN screenings s ON s.id = b.screening_id
     WHERE b.id = NEW.booking_id
       AND b.status = 'paid'
       AND b.customer_id = NEW.customer_id
       AND s.movie_id = NEW.movie_id
  ) THEN
    RAISE EXCEPTION 'Відгук можна залишити лише за оплаченим бронюванням на цей фільм'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_reviews_booking
BEFORE INSERT OR UPDATE OF booking_id, movie_id, customer_id ON reviews
FOR EACH ROW EXECUTE FUNCTION check_review_booking();

CREATE TABLE customer_sessions (
  token_hash  CHAR(64)     PRIMARY KEY,
  customer_id INTEGER      NOT NULL REFERENCES customers (id) ON DELETE CASCADE,
  created_at  TIMESTAMP(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  expires_at  TIMESTAMP(0) NOT NULL,
  user_agent  VARCHAR(300),
  CHECK (expires_at > created_at)
);

CREATE INDEX idx_customer_sessions_customer ON customer_sessions (customer_id);
