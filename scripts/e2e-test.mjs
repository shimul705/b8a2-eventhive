// End-to-end checks of every rule in the assignment spec.
// Usage: BASE_URL=http://localhost:5000 node scripts/e2e-test.mjs
const BASE = process.env.BASE_URL || "http://localhost:5000";
const API = `${BASE}/api/v1`;
const run = Date.now();

let passed = 0;
let failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name} ${extra}`);
  }
};

const call = async (method, path, { token, body, raw, headers = {} } = {}) => {
  const h = { ...headers };
  if (body !== undefined && !raw) h["Content-Type"] = "application/json";
  if (raw !== undefined) h["Content-Type"] = "application/json";
  if (token) h.Authorization = token;
  const res = await fetch(`${API}${path}`, {
    method,
    headers: h,
    body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {}
  return { status: res.status, json };
};

const future = (days) => new Date(Date.now() + days * 864e5).toISOString();
const past = (days) => new Date(Date.now() - days * 864e5).toISOString();
const section = (t) => console.log(`\n${t}`);
const isErr = (r, status) =>
  r.status === status && r.json?.success === false && typeof r.json?.message === "string";
const keys = (o) => Object.keys(o || {}).sort().join(",");

const eventBody = (over = {}) => ({
  title: `TypeScript Advanced ${run}`,
  description: "Deep dive into enterprise TS patterns and modular design.",
  category: "tech",
  date: future(30),
  location: "Dhaka Tech Hub",
  total_seats: 50,
  price: 1500.0,
  ...over,
});

const main = async () => {
  section("Auth: signup");
  const orgEmail = `org${run}@eventhive.com`;
  let r = await call("POST", "/auth/signup", {
    body: { name: "Sarah Connor", email: orgEmail, password: "securePassword123", role: "organizer" },
  });
  check("201 organizer signup", r.status === 201 && r.json.success === true && r.json.message === "User registered successfully");
  check("signup data keys", keys(r.json.data) === "created_at,email,id,name,role,updated_at", keys(r.json.data));
  check("password never returned", !("password" in r.json.data));
  check("id is a number, role organizer", typeof r.json.data.id === "number" && r.json.data.role === "organizer");
  const org1 = r.json.data;

  r = await call("POST", "/auth/signup", { body: { name: "Org Two", email: `org2_${run}@eventhive.com`, password: "password123", role: "organizer" } });
  const org2 = r.json.data;
  r = await call("POST", "/auth/signup", { body: { name: "Att One", email: `att${run}@eventhive.com`, password: "password123" } });
  check("role defaults to attendee", r.status === 201 && r.json.data.role === "attendee");
  const att1 = r.json.data;
  r = await call("POST", "/auth/signup", { body: { name: "Att Two", email: `att2_${run}@eventhive.com`, password: "password123", role: "attendee" } });
  const att2 = r.json.data;

  r = await call("POST", "/auth/signup", { body: { name: "X", email: orgEmail, password: "password123" } });
  check("409 duplicate email", isErr(r, 409));
  r = await call("POST", "/auth/signup", { body: { name: "X", email: orgEmail.toUpperCase(), password: "password123" } });
  check("409 duplicate email (case-insensitive)", isErr(r, 409));

  for (const [label, body] of [
    ["missing name", { email: "a@b.com", password: "password123" }],
    ["invalid email", { name: "A", email: "nope", password: "password123" }],
    ["short password", { name: "A", email: "a@b.com", password: "123" }],
    ["missing password", { name: "A", email: "a@b.com" }],
    ["invalid role", { name: "A", email: "a@b.com", password: "password123", role: "admin" }],
    ["empty body", {}],
  ]) {
    r = await call("POST", "/auth/signup", { body });
    check(`400 signup ${label}`, isErr(r, 400) && r.json.message === "Validation Error" && Array.isArray(r.json.errors) && r.json.errors.length > 0 && r.json.errors[0].field !== undefined);
  }
  r = await call("POST", "/auth/signup");
  check("400 signup with no body at all", isErr(r, 400));
  r = await call("POST", "/auth/signup", { raw: "{bad json" });
  check("400 malformed JSON", isErr(r, 400));

  section("Auth: login");
  const login = async (email, password = "password123") => call("POST", "/auth/login", { body: { email, password } });
  r = await call("POST", "/auth/login", { body: { email: orgEmail, password: "securePassword123" } });
  check("200 login", r.status === 200 && r.json.success && r.json.message === "Login successful");
  check("login data shape", keys(r.json.data) === "token,user" && keys(r.json.data.user) === "email,id,name,role", keys(r.json.data?.user));
  const orgToken = r.json.data.token;
  const payload = JSON.parse(Buffer.from(orgToken.split(".")[1], "base64url").toString());
  check("JWT payload has id & role", payload.id === org1.id && payload.role === "organizer" && payload.exp > payload.iat);
  const wrongPw = await call("POST", "/auth/login", { body: { email: orgEmail, password: "wrong" } });
  const noUser = await login(`nobody${run}@x.com`);
  check("401 wrong password", isErr(wrongPw, 401));
  check("401 unknown email, same message", isErr(noUser, 401) && noUser.json.message === wrongPw.json.message);
  r = await call("POST", "/auth/login", { body: { email: "bad" } });
  check("400 login validation", isErr(r, 400));
  const org2Token = (await login(org2.email)).json.data.token;
  const att1Token = (await login(att1.email)).json.data.token;
  const att2Token = (await login(att2.email)).json.data.token;

  section("Events: create");
  r = await call("POST", "/events", { body: eventBody() });
  check("401 no token", isErr(r, 401));
  r = await call("POST", "/events", { token: "garbage", body: eventBody() });
  check("401 invalid token", isErr(r, 401));
  r = await call("POST", "/events", { token: "Bearer ", body: eventBody() });
  check("401 empty bearer", isErr(r, 401));
  r = await call("POST", "/events", { token: `Bearer ${att1Token}`, body: eventBody() });
  check("403 attendee cannot create", isErr(r, 403));
  r = await call("POST", "/events", { token: `Bearer ${orgToken}`, body: eventBody() });
  check("201 create (Bearer header)", r.status === 201 && r.json.message === "Event created successfully");
  const ev = r.json.data;
  check("event keys", keys(ev) === "available_seats,category,created_at,date,description,id,location,organizer_id,price,title,total_seats,updated_at", keys(ev));
  check("price is '1500.00' string", ev.price === "1500.00", String(ev.price));
  check("available_seats = total_seats", ev.available_seats === 50 && ev.total_seats === 50);
  check("organizer_id from token", ev.organizer_id === org1.id);
  r = await call("POST", "/events", { token: orgToken, body: { ...eventBody({ title: `Plain token ${run}` }), organizer_id: 9999 } });
  check("201 create (raw token header), body organizer_id ignored", r.status === 201 && r.json.data.organizer_id === org1.id);
  const ev2 = r.json.data;
  for (const [label, over] of [
    ["total_seats 0", { total_seats: 0 }],
    ["total_seats negative", { total_seats: -5 }],
    ["total_seats float", { total_seats: 2.5 }],
    ["total_seats string", { total_seats: "10" }],
    ["negative price", { price: -1 }],
    ["price string", { price: "abc" }],
    ["price 3 decimals", { price: 10.555 }],
    ["missing title", { title: undefined }],
    ["empty title", { title: "  " }],
    ["bad date", { date: "not-a-date" }],
    ["missing location", { location: undefined }],
    ["missing category", { category: undefined }],
    ["missing description", { description: undefined }],
  ]) {
    r = await call("POST", "/events", { token: orgToken, body: eventBody(over) });
    check(`400 create ${label}`, isErr(r, 400) && Array.isArray(r.json.errors));
  }
  r = await call("POST", "/events", { token: orgToken, body: eventBody({ price: 0, title: `Free event ${run}` }) });
  check("price 0 allowed", r.status === 201 && r.json.data.price === "0.00");

  section("Events: list / search / get");
  r = await call("GET", "/events");
  check("200 public list", r.status === 200 && Array.isArray(r.json.data) && r.json.message === "Events retrieved successfully");
  check("newest first", r.json.data.every((e, i, a) => i === 0 || new Date(a[i - 1].created_at) >= new Date(e.created_at)));
  r = await call("GET", `/events?search=${encodeURIComponent(`typescript advanced ${run}`)}`);
  check("search title case-insensitive", r.json.data.length === 1 && r.json.data[0].id === ev.id);
  r = await call("GET", `/events?search=${encodeURIComponent("ENTERPRISE ts patterns")}`);
  check("search description", r.json.data.some((e) => e.id === ev.id));
  r = await call("GET", `/events?search=zzz_no_match_${run}`);
  check("empty search result -> 200 []", r.status === 200 && Array.isArray(r.json.data) && r.json.data.length === 0);
  r = await call("GET", `/events?search=%25`);
  check("% treated literally", r.status === 200 && r.json.data.length === 0);
  r = await call("GET", `/events?search=`);
  check("empty search = all", r.status === 200 && r.json.data.length >= 3);
  r = await call("GET", `/events?search=a&search=b`);
  check("array search -> 400", isErr(r, 400));
  r = await call("GET", `/events/${ev.id}`);
  check("200 get by id", r.status === 200 && r.json.message === "Event retrieved successfully");
  check("organizer object", JSON.stringify(r.json.data.organizer) === JSON.stringify({ id: org1.id, name: "Sarah Connor", email: orgEmail }), JSON.stringify(r.json.data.organizer));
  check("get-by-id keys", keys(r.json.data) === "available_seats,category,created_at,date,description,id,location,organizer,organizer_id,price,title,total_seats,updated_at");
  r = await call("GET", `/events/99999999`);
  check("404 event not found", isErr(r, 404));
  for (const id of ["abc", "0", "-1", "1.5", "99999999999"]) {
    r = await call("GET", `/events/${id}`);
    check(`400 invalid id '${id}'`, isErr(r, 400));
  }

  section("Bookings: create");
  r = await call("POST", "/bookings", { body: { event_id: ev.id, tickets_booked: 1 } });
  check("401 no token", isErr(r, 401));
  r = await call("POST", "/bookings", { token: att1Token, body: { event_id: 99999999, tickets_booked: 1 } });
  check("404 event not found", isErr(r, 404));
  r = await call("POST", "/bookings", { token: orgToken, body: { event_id: ev.id, tickets_booked: 1 } });
  check("403 organizer books own event", isErr(r, 403));
  for (const [label, body] of [
    ["tickets 0", { event_id: ev.id, tickets_booked: 0 }],
    ["tickets negative", { event_id: ev.id, tickets_booked: -2 }],
    ["tickets float", { event_id: ev.id, tickets_booked: 1.5 }],
    ["tickets string", { event_id: ev.id, tickets_booked: "2" }],
    ["missing event_id", { tickets_booked: 1 }],
    ["event_id string", { event_id: "abc", tickets_booked: 1 }],
    ["empty body", {}],
  ]) {
    r = await call("POST", "/bookings", { token: att1Token, body });
    check(`400 ${label}`, isErr(r, 400) && Array.isArray(r.json.errors));
  }
  r = await call("POST", "/bookings", { token: att1Token, body: { event_id: ev.id, tickets_booked: 2 } });
  check("201 booking", r.status === 201 && r.json.message === "Tickets booked successfully");
  const bk1 = r.json.data;
  check("booking keys", keys(bk1) === "attendee_id,created_at,event_id,id,status,tickets_booked,total_price,updated_at", keys(bk1));
  check("total_price '3000.00' & confirmed", bk1.total_price === "3000.00" && bk1.status === "confirmed" && bk1.attendee_id === att1.id && bk1.event_id === ev.id);
  r = await call("GET", `/events/${ev.id}`);
  check("available_seats decremented to 48", r.json.data.available_seats === 48);
  r = await call("POST", "/bookings", { token: att2Token, body: { event_id: ev.id, tickets_booked: 49 } });
  check("400 insufficient seats", isErr(r, 400) && /seat/i.test(r.json.message));
  r = await call("POST", "/bookings", { token: org2Token, body: { event_id: ev.id, tickets_booked: 8 } });
  check("another organizer CAN book", r.status === 201 && r.json.data.total_price === "12000.00");
  const bkOrg2 = r.json.data;
  // sold = 10 now
  const pastEv = (await call("POST", "/events", { token: orgToken, body: eventBody({ title: `Past ${run}`, date: past(2) }) })).json.data;
  check("past event can be created", !!pastEv?.id);
  r = await call("POST", "/bookings", { token: att1Token, body: { event_id: pastEv.id, tickets_booked: 1 } });
  check("400 event already passed", isErr(r, 400));

  section("Events: update (seat adjustment)");
  r = await call("PATCH", `/events/${ev.id}`, { token: att1Token, body: { title: "x" } });
  check("403 attendee", isErr(r, 403));
  r = await call("PATCH", `/events/${ev.id}`, { token: org2Token, body: { title: "Hijack" } });
  check("403 non-owner organizer", isErr(r, 403));
  r = await call("PATCH", `/events/99999999`, { token: orgToken, body: { title: "x" } });
  check("404 not found", isErr(r, 404));
  r = await call("PATCH", `/events/99999999`, { token: org2Token, body: { title: "x" } });
  check("404 before 403 (existence first)", isErr(r, 404));
  r = await call("PATCH", `/events/${ev.id}`, { body: { title: "x" } });
  check("401 no token", isErr(r, 401));
  r = await call("PATCH", `/events/${ev.id}`, { token: orgToken, body: {} });
  check("400 empty body", isErr(r, 400));
  r = await call("PATCH", `/events/${ev.id}`, { token: orgToken, body: { unknown_field: 1 } });
  check("400 only unknown fields", isErr(r, 400));
  r = await call("PATCH", `/events/${ev.id}`, { token: orgToken, body: { total_seats: 0 } });
  check("400 total_seats 0", isErr(r, 400));
  r = await call("PATCH", `/events/${ev.id}`, { token: orgToken, body: { price: -3 } });
  check("400 negative price", isErr(r, 400));
  r = await call("PATCH", `/events/abc`, { token: orgToken, body: { title: "x" } });
  check("400 invalid id", isErr(r, 400));
  r = await call("PATCH", `/events/${ev.id}`, { token: orgToken, body: { total_seats: 9 } });
  check("400 total_seats below sold (10)", isErr(r, 400));
  r = await call("GET", `/events/${ev.id}`);
  check("failed update changed nothing", r.json.data.total_seats === 50 && r.json.data.available_seats === 40);
  const before = r.json.data;
  r = await call("PATCH", `/events/${ev.id}`, { token: orgToken, body: { title: "TypeScript Masterclass", total_seats: 60 } });
  check("200 update", r.status === 200 && r.json.message === "Event updated successfully");
  check("title changed, total 60, available = 60 - 10 = 50", r.json.data.title === "TypeScript Masterclass" && r.json.data.total_seats === 60 && r.json.data.available_seats === 50, JSON.stringify(r.json.data));
  check("other fields untouched", r.json.data.description === before.description && r.json.data.price === "1500.00" && r.json.data.location === before.location && r.json.data.category === "tech");
  check("updated_at refreshed", new Date(r.json.data.updated_at) > new Date(before.updated_at));
  r = await call("PATCH", `/events/${ev.id}`, { token: orgToken, body: { price: 2000.5 } });
  check("price update, seats unchanged", r.status === 200 && r.json.data.price === "2000.50" && r.json.data.available_seats === 50 && r.json.data.total_seats === 60);
  r = await call("PATCH", `/events/${ev.id}`, { token: orgToken, body: { total_seats: 10 } });
  check("total_seats == sold -> available 0 allowed", r.status === 200 && r.json.data.available_seats === 0);
  r = await call("POST", "/bookings", { token: att2Token, body: { event_id: ev.id, tickets_booked: 1 } });
  check("sold out -> 400", isErr(r, 400));
  r = await call("PATCH", `/events/${ev.id}`, { token: orgToken, body: { total_seats: 60, price: 1500 } });
  check("restore seats 60 / price 1500", r.status === 200 && r.json.data.available_seats === 50 && r.json.data.price === "1500.00");
  r = await call("GET", "/bookings", { token: att1Token });
  check("existing booking keeps original total_price after price change", r.json.data.find((b) => b.id === bk1.id)?.total_price === "3000.00");

  section("Bookings: list");
  r = await call("GET", "/bookings");
  check("401 no token", isErr(r, 401));
  const bk2 = (await call("POST", "/bookings", { token: att1Token, body: { event_id: ev2.id, tickets_booked: 3 } })).json.data;
  r = await call("GET", "/bookings", { token: att1Token });
  check("200 list", r.status === 200 && r.json.message === "Bookings retrieved successfully" && r.json.data.length === 2);
  check("newest first", r.json.data[0].id === bk2.id && r.json.data[1].id === bk1.id);
  check("only own bookings", r.json.data.every((b) => [bk1.id, bk2.id].includes(b.id)));
  check("item keys", keys(r.json.data[0]) === "created_at,event,id,status,tickets_booked,total_price", keys(r.json.data[0]));
  check("nested event keys", keys(r.json.data[1].event) === "date,id,location,title", keys(r.json.data[1].event));
  check("nested event title is current", r.json.data[1].event.title === "TypeScript Masterclass");
  r = await call("GET", "/bookings", { token: att2Token });
  check("empty list -> 200 []", r.status === 200 && Array.isArray(r.json.data) && r.json.data.length === 0);
  r = await call("GET", "/bookings", { token: org2Token });
  check("organizer can list own bookings", r.status === 200 && r.json.data.length === 1 && r.json.data[0].id === bkOrg2.id);

  section("Bookings: cancel");
  r = await call("PATCH", `/bookings/${bk1.id}/cancel`);
  check("401 no token", isErr(r, 401));
  r = await call("PATCH", `/bookings/99999999/cancel`, { token: att1Token });
  check("404 booking not found", isErr(r, 404));
  r = await call("PATCH", `/bookings/abc/cancel`, { token: att1Token });
  check("400 invalid id", isErr(r, 400));
  r = await call("PATCH", `/bookings/${bk1.id}/cancel`, { token: att2Token });
  check("403 other user's booking", isErr(r, 403));
  r = await call("PATCH", `/bookings/${bk1.id}/cancel`, { token: orgToken });
  check("403 organizer of event can't cancel others' booking", isErr(r, 403));
  r = await call("PATCH", `/bookings/${bk1.id}/cancel`, { token: att1Token });
  check("200 cancel", r.status === 200 && r.json.message === "Booking cancelled successfully" && r.json.data.status === "cancelled");
  check("cancel keys", keys(r.json.data) === "attendee_id,created_at,event_id,id,status,tickets_booked,total_price,updated_at");
  check("updated_at refreshed", new Date(r.json.data.updated_at) > new Date(r.json.data.created_at));
  r = await call("GET", `/events/${ev.id}`);
  check("seats returned (50 + 2 = 52)", r.json.data.available_seats === 52, String(r.json.data.available_seats));
  r = await call("PATCH", `/bookings/${bk1.id}/cancel`, { token: att1Token });
  check("409 already cancelled", isErr(r, 409));
  r = await call("GET", `/events/${ev.id}`);
  check("no double seat return", r.json.data.available_seats === 52);
  // cancel after event passed: book, then move the event date to the past
  const ev3 = (await call("POST", "/events", { token: orgToken, body: eventBody({ title: `Soon ${run}` }) })).json.data;
  const bk3 = (await call("POST", "/bookings", { token: att2Token, body: { event_id: ev3.id, tickets_booked: 1 } })).json.data;
  await call("PATCH", `/events/${ev3.id}`, { token: orgToken, body: { date: past(1) } });
  r = await call("PATCH", `/bookings/${bk3.id}/cancel`, { token: att2Token });
  check("400 cancel after event passed", isErr(r, 400));

  section("Events: delete");
  r = await call("DELETE", `/events/${ev.id}`, { token: att1Token });
  check("403 attendee", isErr(r, 403));
  r = await call("DELETE", `/events/${ev.id}`);
  check("401 no token", isErr(r, 401));
  r = await call("DELETE", `/events/99999999`, { token: orgToken });
  check("404 not found", isErr(r, 404));
  r = await call("DELETE", `/events/99999999`, { token: org2Token });
  check("404 before 403", isErr(r, 404));
  r = await call("DELETE", `/events/${ev.id}`, { token: org2Token });
  check("403 non-owner", isErr(r, 403));
  r = await call("DELETE", `/events/abc`, { token: orgToken });
  check("400 invalid id", isErr(r, 400));
  r = await call("DELETE", `/events/${ev.id}`, { token: orgToken });
  check("400 event has confirmed bookings (org2's booking)", isErr(r, 400));
  r = await call("GET", `/events/${ev.id}`);
  check("event still exists", r.status === 200);
  await call("PATCH", `/bookings/${bkOrg2.id}/cancel`, { token: org2Token });
  r = await call("DELETE", `/events/${ev.id}`, { token: orgToken });
  check("200 delete once all bookings cancelled", r.status === 200 && r.json.success === true && r.json.message === "Event deleted successfully" && r.json.data === null, JSON.stringify(r.json));
  r = await call("GET", `/events/${ev.id}`);
  check("deleted event -> 404", isErr(r, 404));
  r = await call("GET", "/bookings", { token: att1Token });
  check("cancelled bookings cascade-deleted with event", r.json.data.length === 1 && r.json.data[0].id === bk2.id);

  section("Concurrency: no overselling");
  const hot = (await call("POST", "/events", { token: orgToken, body: eventBody({ title: `Hot ${run}`, total_seats: 5 }) })).json.data;
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      call("POST", "/bookings", { token: i % 2 ? att1Token : att2Token, body: { event_id: hot.id, tickets_booked: 1 } }),
    ),
  );
  const ok = results.filter((x) => x.status === 201).length;
  const bad = results.filter((x) => x.status === 400).length;
  r = await call("GET", `/events/${hot.id}`);
  check(`exactly 5 of 20 succeed (got ${ok}), rest 400 (got ${bad})`, ok === 5 && bad === 15);
  check("available_seats ends at 0", r.json.data.available_seats === 0);

  section("Misc");
  r = await call("GET", "/nope");
  check("unknown route -> JSON 404", isErr(r, 404));
  const root = await fetch(`${BASE}/`);
  check("GET / works", root.status === 200);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
};

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
