/**
 * Official Outliers Templates & Automated Warning Messages
 */

export const TEMPLATES = {
  RULES: `**Welcome to Outliers!**
Outliers is a community for people with different mindsets, ambitions and a willingness to grow. We are here to work on ourselves, stay accountable and help each other make progress.

To keep this community useful and comfortable for everyone, please follow these rules:

**1. Be respectful**
Treat every member with respect. Harassment, personal attacks, bullying and discrimination are not allowed.

**2. Keep conversations constructive**
Share ideas, ask questions and offer support. Avoid unnecessary arguments, negativity and disruptive behaviour.

**3. Use the correct channels**
Every channel has a specific purpose. Please read the pinned instructions before posting.

**4. Follow the required templates**
Channels have specific posting formats, follow the pinned templates.

**5. No spam or unsolicited promotions**
Do not spam messages, repeatedly tag members or advertise products, services or external communities without permission.

**6. Respect privacy**
Do not share another member's personal information, private conversations or screenshots without their consent.

**7. Be honest about your progress**
This is an accountability community, not a competition. You do not have to be productive every day. Be genuine about your progress and setbacks.

**8. Follow moderator instructions**
Ivy and the moderation team help maintain the server. Repeated violations may result in warnings or other moderation actions.

*Remember: The goal is progress, not perfection. Respect the community and help make Outliers a productive place for everyone.*`,

  WELCOME: `**Welcome to Outliers, <@{member_id}>!**
We're glad to have you here.

Outliers is a space for people who want to think differently, build better habits, work towards meaningful goals and stay accountable.

**Here's where to get started:**
• Read the rules in #rules.
• Introduce yourself in #introductions using the pinned introduction template.
• Use #general to connect and chat with other members.
• Share your daily tasks in #to-dos.
• Check in on your progress in #night-check-in.
• Plan your week in #weekly-goals.
• Set your bigger goals in #12-week-year-goals.

Take your time to explore the community and get comfortable.
One step at a time. Let's grow together!`,

  INTRODUCTIONS: `**Let's get to know each other!**
Use the following template to introduce yourself. You don't have to share anything you're uncomfortable with.

📋 **Introduction Template**
**1. Name / Nickname:**
[What should we call you?]

**2. What do you currently do?**
[Student, working professional, entrepreneur, freelancer, etc.]

**3. What are you currently working towards?**
[Your personal, academic, fitness or professional goals.]

**4. What would you like to improve?**
[Focus, discipline, consistency, confidence, productivity, etc.]

**5. What are your interests or hobbies?**
[Share a little about yourself.]

**6. What do you hope to gain from Outliers?**
[Accountability, productivity, connections, motivation, personal growth, etc.]

*A little introduction can be the beginning of a great journey.*`,

  GENERAL: `**General Discussion**
This is the space to connect, communicate and get to know other members.

**You can use this channel to:**
• Have casual conversations.
• Share thoughts, ideas and experiences.
• Ask questions and seek suggestions.
• Discuss books, learning, productivity and personal growth.
• Share interesting discoveries and useful resources.
• Encourage and support other members.

**A few things to remember:**
Keep conversations respectful and relevant to the community. Avoid spam, unsolicited promotions and unnecessary tagging.

*Connect. Share. Learn. Grow.*`,

  WEEKLY_GOALS: `**Weekly Planning**
A new week is an opportunity to reset, refocus and make progress.
Take a few minutes at the beginning of each week to plan what you want to accomplish.

📅 **Weekly Goals Template**
**Week:**
[Start date – End date]

**1. My Top 3 Goals This Week:**
[Goal 1]
[Goal 2]
[Goal 3]

**2. Action Plan:**
What specific actions will you take to achieve these goals?
[Action 1]
[Action 2]
[Action 3]

**3. One Habit I Want to Maintain:**
[Example: waking up early, reading, exercise, focused work, etc.]

**4. What Could Distract or Stop Me?**
[Possible challenges or obstacles.]

**5. How Will I Handle Those Challenges?**
[Your solution or backup plan.]

**End-of-Week Reflection (Update Later)**
• What did I accomplish?
• What didn't go as planned?
• What can I improve next week?

*Plan with intention. Execute with consistency. Reflect without judgment.*`,

  TWELVE_WEEK_YEAR: `**Your 12-Week Goals**
Welcome to your 12-week goal-setting space!
Instead of setting goals for an entire year and forgetting about them, break your ambitions into focused 12-week cycles.
Use this template to identify what matters most and create a practical action plan.

🎯 **12-Week Goal-Setting Template**
**12-Week Period:**
[Start date – End date]

**1. List Your Goals**
What do you want to achieve during the next 12 weeks?
[Goal 1]
[Goal 2]
[Goal 3]
[Other goals, if any]

**2. Choose Your 3 Most Important Goals**
[Priority Goal 1]
[Priority Goal 2]
[Priority Goal 3]

**3. Why Are These Goals Important to You?**
[Your reason, motivation and what achieving them would mean to you.]

**4. Define Your Desired Results**
How will you measure success for each goal?
Goal 1: [Measurable outcome]
Goal 2: [Measurable outcome]
Goal 3: [Measurable outcome]

**5. Break Your Goals into Smaller Actions**
What specific actions will you take every week?
Goal 1: [Weekly actions]
Goal 2: [Weekly actions]
Goal 3: [Weekly actions]

**6. What Could Go Wrong?**
Identify possible obstacles, distractions or challenges.

**7. How Will You Handle Them?**
Create a plan for dealing with those challenges.

**8. What Happens If You Don't Achieve These Goals?**
Be honest with yourself. What opportunities or progress might you miss?

**9. Your Commitment**
What are you willing to commit to over the next 12 weeks?
[Write your personal commitment.]

**Progress Updates**
Return to this channel to share your progress, reflect on your results and update your action plan.
*12 weeks of focused action can create meaningful change. Make every week count.*`
};

export const WARNING_MESSAGES = {
  INCORRECT_FORMAT: (memberId: string, channelMention: string) =>
    `hey <@${memberId}>!\nyour message in ${channelMention} was removed because it didn't follow the channel's required posting format.\nplease read the pinned instructions in this channel and repost your message using the correct template.\nthis helps keep the community organised and makes it easier for everyone to follow each other's progress.`,

  UNRELATED_MESSAGE: (memberId: string, channelMention: string) =>
    `hey <@${memberId}>!\nyour message in ${channelMention} was removed because it was unrelated to the purpose of this channel.\nplease make sure you're posting in the correct channel and following its instructions.`,

  REPEATED_VIOLATION: (memberId: string, channelMention: string) =>
    `hey <@${memberId}>!\nthis is a reminder that you've previously been notified about posting guidelines in ${channelMention}.\nyour latest message was removed because it still doesn't follow the required format.\nplease review the pinned instructions and make sure future posts follow the channel guidelines.\nrepeated violations may lead to further moderation action`
};
