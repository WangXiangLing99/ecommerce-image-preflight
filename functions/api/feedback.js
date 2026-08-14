const MAX_SCENE_LENGTH = 80;
const MAX_MESSAGE_LENGTH = 1200;
const MAX_VISITOR_ID_LENGTH = 80;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export async function onRequestPost({ request, env }) {
  if (!env.FEEDBACK_DB) return json({ ok: false, error: "Feedback storage is not configured." }, 503);

  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ ok: false, error: "Invalid JSON payload." }, 400);
  }

  const scene = typeof payload.scene === "string" ? payload.scene.trim() : "";
  const message = typeof payload.message === "string" ? payload.message.trim() : "";
  const visitorId = typeof payload.visitorId === "string" ? payload.visitorId.trim() : "";

  if (!scene || scene.length > MAX_SCENE_LENGTH || !message || message.length > MAX_MESSAGE_LENGTH || !visitorId || visitorId.length > MAX_VISITOR_ID_LENGTH) {
    return json({ ok: false, error: "Invalid feedback content." }, 400);
  }

  try {
    await env.FEEDBACK_DB
      .prepare("INSERT INTO feedback (scene, message, visitor_id) VALUES (?, ?, ?)")
      .bind(scene, message, visitorId)
      .run();
    return json({ ok: true }, 201);
  } catch (error) {
    console.error("Feedback submission failed.", error);
    return json({ ok: false, error: "Unable to save feedback." }, 500);
  }
}
