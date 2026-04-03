export async function tryOnCentralizedAI(person_image, garment_image, garment_type = "top") {
  const url = process.env.CENTRALIZED_AI_URL;
  const apiKey = process.env.CENTRALIZED_AI_KEY;

  if (!url) {
    throw new Error("CENTRALIZED_AI_URL is not set in server .env");
  }

  // Strip prefix if necessary, like the Gemini implementation
  const cleanPerson = (person_image || "").replace(/^data:image\/\w+;base64,/, "");
  const cleanGarment = (garment_image || "").replace(/^data:image\/\w+;base64,/, "");

  // The API expects actual file uploads (UploadFile), not raw strings
  const personBuffer = Buffer.from(cleanPerson, "base64");
  const personBlob = new Blob([personBuffer], { type: "image/jpeg" });

  const garmentBuffer = Buffer.from(cleanGarment, "base64");
  const garmentBlob = new Blob([garmentBuffer], { type: "image/jpeg" });

  const formData = new FormData();
  // Pass filenames 'person.jpg' and 'garment.jpg' so the API recognizes them as files
  formData.append("person_image", personBlob, "person.jpg");
  formData.append("garment_image", garmentBlob, "garment.jpg");

  // Map garment_type to the strictly lowercase values expected by the new API
  const validTypes = { top: "top", bottom: "bottom", dress: "dress" };
  const standardizedType = validTypes[(garment_type || "top").toLowerCase()] || "top";
  formData.append("garment_type", standardizedType);

  const headers = {};
  if (apiKey) {
    headers["Authorization"] = `Bearer ${apiKey}`;
  }

  try {
    const response = await fetch(url, {
      method: "POST",
      headers,
      body: formData,
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Centralized AI API returned status ${response.status}: ${errorText}`);
    }

    const data = await response.json();

    // The Centralized AI returns the generated base64 string in 'result_image'
    const returnedImageBase64 = data?.result_image || data?.image || data?.output;

    if (!returnedImageBase64) {
      throw new Error("Centralized AI returned no image data");
    }

    // Return safely with data URL prefix
    if (returnedImageBase64.startsWith("data:image")) {
      return returnedImageBase64;
    } else {
      return `data:image/png;base64,${returnedImageBase64}`;
    }
  } catch (err) {
    console.warn(`[Centralized AI] failed:`, err.message);
    throw err;
  }
}
