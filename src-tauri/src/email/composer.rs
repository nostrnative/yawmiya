use anyhow::Result;
use lettre::Message;

pub struct EmailDetails {
    pub to: String,
    pub cc: Vec<String>,
    pub subject: String,
    pub body: String,
}

pub fn compose_email(details: EmailDetails, from: &str) -> Result<Message> {
    let mut builder = Message::builder()
        .from(from.parse()?)
        .to(details.to.parse()?)
        .subject(details.subject);

    for cc in details.cc {
        builder = builder.cc(cc.parse()?);
    }

    let email = builder.body(details.body)?;

    Ok(email)
}
