// Shows the result of a sign-up (the form comes back to /beta/?thanks or ?error=…).
const q = new URLSearchParams(location.search);
const WHY = {
  missing: "Please enter your name and a valid email address.",
  save: "We couldn't save your sign-up just now. Please try again in a minute.",
  form: "Something went wrong sending the form. Please try again.",
};
if (q.has("thanks")) {
  document.getElementById("thanks").hidden = false;
  document.querySelector(".beta-form").hidden = true;
} else if (q.has("error")) {
  document.getElementById("error-text").textContent = WHY[q.get("error")] ?? WHY.form;
  document.getElementById("error").hidden = false;
}
