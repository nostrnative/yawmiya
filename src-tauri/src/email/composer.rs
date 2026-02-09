use anyhow::Result;
use lettre::Message;

pub struct EmailDetails {
    pub to: String,
    pub subject: String,
    pub body: String,
}

pub fn compose_email(details: EmailDetails, from: &str) -> Result<Message> {
    let email = Message::builder()
        .from(from.parse()?)
        .to(details.to.parse()?)
        .subject(details.subject)
        .body(details.body)?;

    Ok(email)
}
