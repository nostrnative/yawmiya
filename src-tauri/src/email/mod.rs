pub mod composer;

use crate::email::composer::{compose_email, EmailDetails};
use lettre::transport::smtp::authentication::Credentials;
use lettre::{AsyncSmtpTransport, AsyncTransport, Tokio1Executor};
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize)]
pub struct SmtpConfig {
    pub server: String,
    pub port: u16,
    pub username: String,
    pub password: String,
    pub from_email: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LlmConfig {
    pub instruction: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ServiceConfig {
    pub endpoint: String,
    pub api_key: String,
    pub payment_method: String,
}

#[tauri::command]
pub async fn send_email(
    config: SmtpConfig,
    recipient: String,
    cc_emails: Vec<String>,
    subject: String,
    body: String,
) -> Result<(), String> {
    let details = EmailDetails {
        to: recipient,
        cc: cc_emails,
        subject,
        body,
    };

    let email = compose_email(details, &config.from_email)
        .map_err(|e| format!("Failed to compose email: {}", e))?;

    let creds = Credentials::new(config.username, config.password);

    let mailer = AsyncSmtpTransport::<Tokio1Executor>::relay(&config.server)
        .map_err(|e| format!("SMTP relay error: {}", e))?
        .port(config.port)
        .credentials(creds)
        .build();

    mailer
        .send(email)
        .await
        .map_err(|e| format!("Failed to send email: {}", e))?;

    Ok(())
}

#[tauri::command]
pub async fn send_email_via_llm(
    _config: LlmConfig,
    recipient: String,
    cc_emails: Vec<String>,
    subject: String,
    body: String,
) -> Result<(), String> {
    // For LLM method, we'll compose the email and send it via SMTP
    // The LLM instruction can be used to enhance the email content
    let details = EmailDetails {
        to: recipient,
        cc: cc_emails,
        subject,
        body,
    };

    let email = compose_email(details, "noreply@yawmiya.app")
        .map_err(|e| format!("Failed to compose email: {}", e))?;

    // Use a default SMTP server for LLM-generated emails
    let creds = Credentials::new("apikey".to_string(), "YOUR_RESEND_API_KEY".to_string());

    let mailer = AsyncSmtpTransport::<Tokio1Executor>::relay("smtp.resend.com")
        .map_err(|e| format!("SMTP relay error: {}", e))?
        .port(587)
        .credentials(creds)
        .build();

    mailer
        .send(email)
        .await
        .map_err(|e| format!("Failed to send email via LLM: {}", e))?;

    Ok(())
}

#[tauri::command]
pub async fn send_email_via_service(
    config: ServiceConfig,
    recipient: String,
    cc_emails: Vec<String>,
    subject: String,
    body: String,
) -> Result<(), String> {
    // Create the request payload for the external email service
    let client = reqwest::Client::new();
    let payload = serde_json::json!({
        "to": recipient,
        "cc": cc_emails,
        "subject": subject,
        "body": body,
        "payment_method": config.payment_method,
    });

    let response = client
        .post(&config.endpoint)
        .header(
            "Authorization",
            format!("Bearer {}", "YOUR_RESEND_API_KEY".to_string()),
        )
        .header("Content-Type", "application/json")
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Failed to send request to email service: {}", e))?;

    if !response.status().is_success() {
        let error_text = response
            .text()
            .await
            .unwrap_or_else(|_| "Unknown error".to_string());
        return Err(format!("Email service error: {}", error_text));
    }

    Ok(())
}
