// Built-in starting points, taken from the event manager's own Excel planning sheet
// (To Do List 2.0 and Event Flow 2.0). Added once as a saved template; edit or delete it like any other.
// Plan dates are days before (-) or after (+) the event start.
export const EXCEL_TEMPLATE_NAME = 'Client event checklist (from Excel)';

export const EXCEL_TEMPLATE = {
 "stages": [
  {
   "name": "Event Information",
   "priority": 1,
   "tasks": [
    {
     "title": "Event Title",
     "depends_on": "Vanshaj/Kannha"
    },
    {
     "title": "Audience Type | Specific Size of Company | Specific Industry Audience",
     "depends_on": "Vanshaj/Kannha"
    },
    {
     "title": "Theme/Topic of Event",
     "depends_on": "Vanshaj/Kannha"
    },
    {
     "title": "Event Topic's Deck",
     "depends_on": "Vanshaj/Kannha"
    },
    {
     "title": "Agenda",
     "depends_on": "Vanshaj/Kannha"
    },
    {
     "title": "Speakers Information",
     "depends_on": "Vanshaj/Kannha"
    },
    {
     "title": "Demo Station Set-up Requirement",
     "depends_on": "Vanshaj/Kannha"
    },
    {
     "title": "Ask Client To Share Branding Guidelines with .SVG Files (Logo, etc)",
     "depends_on": "Vanshaj/Kannha"
    },
    {
     "title": "Hotel Rooms Requirement",
     "depends_on": "Vanshaj/Kannha"
    },
    {
     "title": "Flight/Train/Bus Requirement",
     "depends_on": "Vanshaj/Kannha"
    },
    {
     "title": "Cab Requirement",
     "depends_on": "Vanshaj/Kannha"
    }
   ],
   "offset": -45
  },
  {
   "name": "Venue",
   "priority": 1,
   "tasks": [
    {
     "title": "Venue Quote & Selection with Liquor Price List",
     "depends_on": "Kannha"
    },
    {
     "title": "Negotiations (Per Plate, Venue Rental, MR, Liquor Discount, sandwich on client arrival) & TDS Procedure",
     "depends_on": "Kannha"
    },
    {
     "title": "Provide Company Details & Hotel Membership Details",
     "depends_on": "Kannha"
    },
    {
     "title": "Read Contract",
     "depends_on": "Kannha"
    },
    {
     "title": "Share contract with Stake Holders for Sign",
     "depends_on": "Kannha"
    },
    {
     "title": "Share Signed Contract with Hotel",
     "depends_on": "Kannha"
    },
    {
     "title": "Hotel First Advance Payment",
     "depends_on": "Kannha"
    },
    {
     "title": "Hotel Final Advance Payment",
     "depends_on": "Kannha"
    }
   ],
   "offset": -45
  },
  {
   "name": "Event Data",
   "priority": 1,
   "tasks": [
    {
     "title": "Whatsapp Group",
     "depends_on": "Kannha/Client"
    },
    {
     "title": "Data From Client",
     "depends_on": "Vanshaj/Data Team/Client"
    },
    {
     "title": "Data Preperation",
     "depends_on": "Shubham"
    },
    {
     "title": "Share Avadhesh Prepared Data with Client For Approval",
     "depends_on": "Kannha"
    }
   ],
   "offset": -45
  },
  {
   "name": "Landing Page & EDM",
   "priority": 1,
   "tasks": [
    {
     "title": "Hero Picture",
     "depends_on": "Kannha"
    },
    {
     "title": "Landing Page Creation",
     "depends_on": "Kannha/Nikhil"
    },
    {
     "title": "EDM",
     "depends_on": "Arun"
    }
   ],
   "offset": -45
  },
  {
   "name": "Event Required Staff",
   "priority": 2,
   "tasks": [
    {
     "title": "Indeed/LInkedin Post For Registration Desk Staff & Shortlist",
     "depends_on": "Kannha"
    },
    {
     "title": "Indeed/LInkedin Post For Emcee & Shortlist",
     "depends_on": "Kannha"
    }
   ],
   "offset": -30
  },
  {
   "name": "Event Calling",
   "priority": 2,
   "tasks": [
    {
     "title": "Prepare Invite Email & Invite Whatsapp",
     "depends_on": "Kannha/Apurva"
    },
    {
     "title": "Provide Calling Data, Invite Email, Invite Whatsapp",
     "depends_on": "Shubham/Apurva"
    },
    {
     "title": "Calling Update",
     "depends_on": "Apurva/Kannha"
    },
    {
     "title": "Create Google Sheet",
     "depends_on": "Apurva/Kannha"
    },
    {
     "title": "Regular Registrations Update in Sheet",
     "depends_on": "Apurva/Shubham/Kannha"
    }
   ],
   "offset": -30
  },
  {
   "name": "Photographer",
   "priority": 2,
   "tasks": [
    {
     "title": "Photographer Selection",
     "depends_on": "Kannha"
    },
    {
     "title": "Book with Advance Payment",
     "depends_on": "Kannha"
    },
    {
     "title": "Hotel (Outside + Inside) Guest Arrival While handing over ID cards Cab arrival picture (If possible) Branding (Check for color accuracy in photos) Registration desk Candid Picture of event Special attention to speakers pictures Cinematic Videos of event Ask customers to click picture with selfie stand/backdrop Group Picture of guest & client While handing over Gifts Short Video Testimonials with bluetooth collar mic Event Highlight Video Client expectation of having 250 clicks at least",
     "depends_on": "Kannha"
    }
   ],
   "offset": -30
  },
  {
   "name": "Small Elements",
   "priority": 2,
   "tasks": [
    {
     "title": "Leaflet",
     "depends_on": "Kannha"
    },
    {
     "title": "Guest ID Cards",
     "depends_on": "Kannha"
    },
    {
     "title": "HOST ID Cards",
     "depends_on": "Kannha"
    },
    {
     "title": "Coaster",
     "depends_on": "Kannha"
    },
    {
     "title": "LanYard Strip",
     "depends_on": "Kannha"
    },
    {
     "title": "Gift Bag Sticker",
     "depends_on": "Kannha"
    },
    {
     "title": "Signage Banner",
     "depends_on": "Kannha"
    },
    {
     "title": "Giveaway Branding",
     "depends_on": "Kannha"
    },
    {
     "title": "Table Tent Card (with Feedback QR)",
     "depends_on": "Kannha"
    },
    {
     "title": "Welcome Video",
     "depends_on": "Kannha"
    },
    {
     "title": "Name Tent Card",
     "depends_on": "Kannha"
    },
    {
     "title": "Table Tent Card (with Registration QR)",
     "depends_on": "Kannha"
    },
    {
     "title": "Greeting Card",
     "depends_on": "Kannha"
    },
    {
     "title": "Table Tent Card (AWS Lift)",
     "depends_on": "Kannha"
    },
    {
     "title": "Feedback Form",
     "depends_on": "Kannha"
    },
    {
     "title": "Props Cut outs",
     "depends_on": "Kannha"
    },
    {
     "title": "Branded Diary",
     "depends_on": "Kannha"
    },
    {
     "title": "Branded Pen",
     "depends_on": "Kannha"
    },
    {
     "title": "Ideation Sheet",
     "depends_on": "Kannha"
    },
    {
     "title": "CMYK Check",
     "depends_on": "Kannha"
    },
    {
     "title": "Spelling Check",
     "depends_on": "Kannha"
    },
    {
     "title": "Branding Guidelines Check",
     "depends_on": "Kannha"
    },
    {
     "title": "Font Check",
     "depends_on": "Kannha"
    }
   ],
   "offset": -30
  },
  {
   "name": "Large Elements",
   "priority": 2,
   "tasks": [
    {
     "title": "3x6 Welcome Standee",
     "depends_on": "Kannha"
    },
    {
     "title": "3x6 Information Standee",
     "depends_on": "Kannha"
    },
    {
     "title": "7x7 BackDrop",
     "depends_on": "Kannha"
    },
    {
     "title": "Projector Screen Masking",
     "depends_on": "Kannha"
    },
    {
     "title": "Registration Desk Masking",
     "depends_on": "Kannha"
    },
    {
     "title": "Table Top Branding",
     "depends_on": "Kannha"
    },
    {
     "title": "Podium Casing",
     "depends_on": "Kannha"
    },
    {
     "title": "4x7 Selfie Stand",
     "depends_on": "Kannha"
    },
    {
     "title": "Demo Station Masking",
     "depends_on": "Kannha"
    },
    {
     "title": "If repeating designs, check for required changes (speaker details, logos, etc)",
     "depends_on": "Kannha"
    }
   ],
   "offset": -30
  },
  {
   "name": "Audio Video System",
   "priority": 2,
   "tasks": [
    {
     "title": "Select Event AV",
     "depends_on": "Kannha"
    },
    {
     "title": "Projector",
     "depends_on": "Kannha"
    },
    {
     "title": "Projector Screen",
     "depends_on": ""
    },
    {
     "title": "LED Screen",
     "depends_on": "Kannha"
    },
    {
     "title": "PA Set-up with Speaker",
     "depends_on": "Kannha"
    },
    {
     "title": "Lapel Mic",
     "depends_on": "Kannha"
    },
    {
     "title": "Handed Mic",
     "depends_on": "Kannha"
    },
    {
     "title": "Book Event AV with Advance",
     "depends_on": "Kannha"
    }
   ],
   "offset": -30
  },
  {
   "name": "Branding",
   "priority": 2,
   "tasks": [
    {
     "title": "Select Event Branding",
     "depends_on": "Kannha"
    },
    {
     "title": "Standees (Star Flex with Black Cloth)",
     "depends_on": "Kannha"
    },
    {
     "title": "BackDrop (Star Flex with Black Cloth)",
     "depends_on": "Kannha"
    },
    {
     "title": "Projector Screen Masking",
     "depends_on": "Kannha"
    },
    {
     "title": "Registration Desk Masking",
     "depends_on": "Kannha"
    },
    {
     "title": "Console Masking",
     "depends_on": "Kannha"
    },
    {
     "title": "Demo Station Masking",
     "depends_on": "Kannha"
    },
    {
     "title": "Table Top Branding (Sunboard)",
     "depends_on": "Kannha"
    },
    {
     "title": "Selfie Stand (Sunboard)",
     "depends_on": "Kannha"
    },
    {
     "title": "Podium Casing (Sunboard)",
     "depends_on": "Kannha"
    },
    {
     "title": "Book Event Branding with Advance",
     "depends_on": "Kannha"
    },
    {
     "title": "Provided Designs To Vendor",
     "depends_on": "Kannha"
    }
   ],
   "offset": -30
  },
  {
   "name": "Giveaways",
   "priority": 2,
   "tasks": [
    {
     "title": "Selection of Giveaway",
     "depends_on": "Kannha/Client"
    },
    {
     "title": "Order Giveaway 25 with Advance",
     "depends_on": "Kannha"
    },
    {
     "title": "Giveaway Branding",
     "depends_on": "Kannha"
    },
    {
     "title": "Giveaway Delivery Update",
     "depends_on": "Kannha"
    },
    {
     "title": "Order 25 Carry Bags ( For Giveaway)",
     "depends_on": "Kannha"
    },
    {
     "title": "Carry Bags Delivery Update",
     "depends_on": "Kannha"
    },
    {
     "title": "Branded Diary & Pen Set Purchasing",
     "depends_on": "Kannha"
    },
    {
     "title": "Branded Diary & Pen Set Branding",
     "depends_on": "Kannha"
    }
   ],
   "offset": -30
  },
  {
   "name": "Event Manager Travel Bookings",
   "priority": 2,
   "tasks": [
    {
     "title": "Hotel",
     "depends_on": "Kannha"
    },
    {
     "title": "Flight",
     "depends_on": "Kannha"
    }
   ],
   "offset": -30
  },
  {
   "name": "Social Media Marketing",
   "priority": 3,
   "tasks": [
    {
     "title": "1st Video Post (About the the event) (A week prior)",
     "depends_on": "Chirag/Kannha",
     "offset": -7
    },
    {
     "title": "2nd GIF Post (Regarding Speakers) (4 days prior)",
     "depends_on": "Chirag/Kannha",
     "offset": -4
    },
    {
     "title": "3rd GIF Post (24 hours to go for the event)",
     "depends_on": "Chirag/Kannha",
     "offset": -1
    }
   ],
   "offset": -7
  },
  {
   "name": "Guest Cab Service",
   "priority": 3,
   "tasks": [
    {
     "title": "Select Cab Service",
     "depends_on": "Kannha"
    },
    {
     "title": "Book Cab Service",
     "depends_on": "Kannha"
    },
    {
     "title": "Cab Booking Advance",
     "depends_on": "Kannha"
    },
    {
     "title": "Update Cab Requirement List",
     "depends_on": "Kannha"
    },
    {
     "title": "Cab & Driver Details Shared with Guest",
     "depends_on": "Vendor"
    }
   ],
   "offset": -10
  },
  {
   "name": "Buffet Menu Selection & Time Table",
   "priority": 3,
   "tasks": [
    {
     "title": "Buffet Menu from Hotel",
     "depends_on": "Kannha"
    },
    {
     "title": "Liquor Menu from Hotel",
     "depends_on": "Kannha"
    },
    {
     "title": "Buffet Menu Selection",
     "depends_on": "Kannha"
    },
    {
     "title": "Liquor Menu Selection",
     "depends_on": "Kannha"
    },
    {
     "title": "Client Approval over Menu",
     "depends_on": "Client"
    },
    {
     "title": "Shared Selected Menu to Hotel",
     "depends_on": "Kannha"
    },
    {
     "title": "Hotel Check List",
     "depends_on": "Kannha"
    },
    {
     "title": "Share Requirement List with Hotel (Rectangle Tables, Linen Color, Mints Bowl, FishBowl, Signage, Chips on Table, Tea Coffee Time with Snacks, Buffet & Drinks Time, Printing, Wifi Demo Booth)",
     "depends_on": "Kannha"
    }
   ],
   "offset": -14
  },
  {
   "name": "Customer Confirmation",
   "priority": 3,
   "tasks": [
    {
     "title": "Call Guest for Confirmation (with Meal & Cab Preference)",
     "depends_on": "Calling Team"
    },
    {
     "title": "Block Calendars",
     "depends_on": "Calling Team"
    },
    {
     "title": "Rejection Emails/Message",
     "depends_on": "Calling Team"
    }
   ],
   "offset": -7
  },
  {
   "name": "Walk Through Presentation",
   "priority": 3,
   "tasks": [
    {
     "title": "Event Walk Through Presentation",
     "depends_on": "Kannha"
    },
    {
     "title": "Schedule Meeting with Client (A Week or Two Prior)",
     "depends_on": "Kannha"
    }
   ],
   "offset": -10
  },
  {
   "name": "Materials Required For Event",
   "priority": 3,
   "tasks": [
    {
     "title": "Welcome Kits",
     "depends_on": "Kannha"
    },
    {
     "title": "Pen & Markers",
     "depends_on": "Kannha"
    },
    {
     "title": "Pin Board",
     "depends_on": "Kannha"
    },
    {
     "title": "Sticky Notes",
     "depends_on": "Kannha"
    },
    {
     "title": "Props Cut Out",
     "depends_on": "Kannha"
    }
   ],
   "offset": -14
  },
  {
   "name": "Event Small Elements Printing",
   "priority": 3,
   "tasks": [
    {
     "title": "Guest ID Card (400 GSM)",
     "depends_on": "Kannha"
    },
    {
     "title": "HOST ID Cards (400 GSM)",
     "depends_on": "Kannha"
    },
    {
     "title": "LanYards Strip",
     "depends_on": "Kannha"
    },
    {
     "title": "Coaster (300 GSM)",
     "depends_on": "Kannha"
    },
    {
     "title": "Leaflet (A4)/(A5) (300GSM)",
     "depends_on": "Kannha"
    },
    {
     "title": "Sheet Gift Sticker (Double Quantity for Both Sides)",
     "depends_on": "Kannha"
    },
    {
     "title": "Sheet Gift Bag Sticker (Double Quantity for Both Sides)",
     "depends_on": "Kannha"
    },
    {
     "title": "Table Tent Feedback QR",
     "depends_on": "Kannha"
    },
    {
     "title": "Name Tent Card",
     "depends_on": "Kannha"
    },
    {
     "title": "Table Tent Registration QR",
     "depends_on": "Kannha"
    },
    {
     "title": "Greeting card (A6)",
     "depends_on": "Kannha"
    },
    {
     "title": "Table Tent AWS Lift",
     "depends_on": "Kannha"
    },
    {
     "title": "Ideation Sheet",
     "depends_on": "Kannha"
    },
    {
     "title": "Welcome Kit Sticker",
     "depends_on": "Kannha"
    },
    {
     "title": "Demo Station Tent Card",
     "depends_on": "Kannha"
    },
    {
     "title": "Table Tent Survey QR",
     "depends_on": "Kannha"
    },
    {
     "title": "Feedback Form",
     "depends_on": "Kannha"
    }
   ],
   "offset": -7
  },
  {
   "name": "Follow up (Day Before Event)",
   "priority": 3,
   "tasks": [
    {
     "title": "AV",
     "depends_on": "Kannha"
    },
    {
     "title": "Branding",
     "depends_on": "Kannha"
    },
    {
     "title": "Photographer",
     "depends_on": "Kannha"
    },
    {
     "title": "Welcome Staff",
     "depends_on": "Kannha"
    },
    {
     "title": "Venue Visit",
     "depends_on": "Kannha"
    },
    {
     "title": "Emcee",
     "depends_on": "Kannha"
    }
   ],
   "offset": -1
  },
  {
   "name": "Preparation Of Event Documents & Hard Copy",
   "priority": 3,
   "tasks": [
    {
     "title": "Event Flow",
     "depends_on": "Kannha"
    },
    {
     "title": "Blank Guest List",
     "depends_on": "Kannha"
    },
    {
     "title": "Guest List (with transport status | without transport status)",
     "depends_on": "Kannha"
    },
    {
     "title": "Rejected List",
     "depends_on": "Kannha"
    },
    {
     "title": "Host List",
     "depends_on": "Kannha"
    },
    {
     "title": "Food Menu",
     "depends_on": "Kannha"
    },
    {
     "title": "Drivers Name & Numbers List Plus Vendor Number",
     "depends_on": "Kannha"
    }
   ],
   "offset": -2
  },
  {
   "name": "Post Event Work",
   "priority": 4,
   "tasks": [
    {
     "title": "Prepare Registrations List & Final Guest List",
     "depends_on": "Kannha"
    },
    {
     "title": "Share Registrations List & Final Guest List with Client",
     "depends_on": "Kannha"
    },
    {
     "title": "Download Event Photos & Testimonials from Photographer link",
     "depends_on": "Kannha"
    },
    {
     "title": "Shortlist & Upload Event Photos & Testimonials",
     "depends_on": "Kannha"
    },
    {
     "title": "Share event photos and testimonials with Client",
     "depends_on": "Kannha"
    },
    {
     "title": "Fill TDS Form (If required)",
     "depends_on": "Kannha"
    },
    {
     "title": "TDS Refund Status",
     "depends_on": "Kannha"
    },
    {
     "title": "Membership Points Status",
     "depends_on": "Kannha"
    },
    {
     "title": "Uploading Ideation Sheet and Share",
     "depends_on": "Kannha/Arun"
    },
    {
     "title": "Share Videos with editor",
     "depends_on": "Kannha"
    },
    {
     "title": "Discuss about Montage video",
     "depends_on": "Chirag/Kannha"
    },
    {
     "title": "Editor Preparing Montage Video",
     "depends_on": "Chirag"
    },
    {
     "title": "Share Montage Video",
     "depends_on": "Kannha"
    },
    {
     "title": "Feedback Form",
     "depends_on": "Kannha"
    },
    {
     "title": "Debrief Event Presentation",
     "depends_on": "Kannha"
    },
    {
     "title": "Schedule Meeting with Client (Within a week post event)",
     "depends_on": "Kannha"
    },
    {
     "title": "Make Pending Payments (Cabs, Branding, AV, Photographer)",
     "depends_on": "Kannha"
    },
    {
     "title": "Share final account details on accounts@avadhesh.co",
     "depends_on": "Kannha"
    }
   ],
   "offset": 7
  }
 ],
 "checklist": [
  {
   "phase": "pre",
   "section": "Registration",
   "item": "Landing Page Designing",
   "owner": ""
  },
  {
   "phase": "pre",
   "section": "Registration",
   "item": "Need To Follow for the Progress",
   "owner": ""
  },
  {
   "phase": "pre",
   "section": "Registration",
   "item": "Calling Team Call Guest",
   "owner": ""
  },
  {
   "phase": "pre",
   "section": "Follow Ups",
   "item": "Designing Team",
   "owner": ""
  },
  {
   "phase": "pre",
   "section": "Follow Ups",
   "item": "Calling Team",
   "owner": ""
  },
  {
   "phase": "pre",
   "section": "Follow Ups",
   "item": "Vendors (Photographer, Branding, Diary & Pen, )",
   "owner": ""
  },
  {
   "phase": "pre",
   "section": "Follow Ups",
   "item": "Deliveries Update",
   "owner": ""
  },
  {
   "phase": "pre",
   "section": "Follow Ups",
   "item": "Welcome Staff",
   "owner": ""
  },
  {
   "phase": "pre",
   "section": "Confirmation Call",
   "item": "Pick & Drop Address & Meal Preference, Food Allergies information",
   "owner": ""
  },
  {
   "phase": "pre",
   "section": "Food & Drinks Selection",
   "item": "Finalise Food & Drinks Menu",
   "owner": "Kannha / Vanshaj / Shashi (drinks)"
  },
  {
   "phase": "pre",
   "section": "Food & Drinks Selection",
   "item": "Need To Ask For The Menu From Hotel",
   "owner": "Kannha / Vanshaj / Shashi (drinks)"
  },
  {
   "phase": "pre",
   "section": "Food & Drinks Selection",
   "item": "Provide to client",
   "owner": "Kannha / Vanshaj / Shashi (drinks)"
  },
  {
   "phase": "pre",
   "section": "Food & Drinks Selection",
   "item": "Share it with hotel back",
   "owner": "Kannha / Vanshaj / Shashi (drinks)"
  },
  {
   "phase": "pre",
   "section": "Required Event Hard Copy",
   "item": "Event Flow/Agenda",
   "owner": "Kannha"
  },
  {
   "phase": "pre",
   "section": "Required Event Hard Copy",
   "item": "Printouts",
   "owner": "Kannha"
  },
  {
   "phase": "pre",
   "section": "Required Event Hard Copy",
   "item": "Guest & Host List",
   "owner": "Kannha"
  },
  {
   "phase": "pre",
   "section": "Required Event Hard Copy",
   "item": "Food Menu",
   "owner": "Kannha"
  },
  {
   "phase": "pre",
   "section": "Required Event Hard Copy",
   "item": "Drivers Name & Numbers List Plus Vendor Number",
   "owner": "Kannha"
  },
  {
   "phase": "pre",
   "section": "Required Event Hard Copy",
   "item": "Demo Station Page Print",
   "owner": "Kannha"
  },
  {
   "phase": "pre",
   "section": "Required Event Hard Copy",
   "item": "QR Code (Registration)",
   "owner": "Kannha"
  },
  {
   "phase": "pre",
   "section": "Cab Service (Pick up)",
   "item": "Book the cab service with a coordinator.",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Cab Service (Pick up)",
   "item": "Follow For Timely Pick Ups",
   "owner": "Kannha"
  },
  {
   "phase": "pre",
   "section": "Cab Service (Pick up)",
   "item": "Provide Vendor the guest list (Name, addresses & number) with the event drop timings (06:00PM) so that they pick accordingly.",
   "owner": "Kannha"
  },
  {
   "phase": "pre",
   "section": "Photographer",
   "item": "Need to Book Photographer",
   "owner": "Kannha"
  },
  {
   "phase": "pre",
   "section": "Photographer",
   "item": "Confirmation Arriving on Time",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Photographer",
   "item": "Follow For Arrival Time",
   "owner": "Kannha"
  },
  {
   "phase": "pre",
   "section": "Photographer",
   "item": "Provide Advance",
   "owner": "Kannha"
  },
  {
   "phase": "pre",
   "section": "Photographer",
   "item": "Special Instructions",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Photographer",
   "item": "Photography Check",
   "owner": "Kannha"
  },
  {
   "phase": "pre",
   "section": "Registration Desk",
   "item": "3 Welcoming Staff",
   "owner": ""
  },
  {
   "phase": "day",
   "section": "Registration Desk",
   "item": "Table, Chairs & Water",
   "owner": ""
  },
  {
   "phase": "post",
   "section": "Registration Desk",
   "item": "Collect Badges, Pens, Hard Board",
   "owner": ""
  },
  {
   "phase": "pre",
   "section": "Registration Desk",
   "item": "Printing ID Card, Welcome Tags, Feedback Form, Greeting Card, & LanYards",
   "owner": ""
  },
  {
   "phase": "day",
   "section": "Registration Desk",
   "item": "Welcoming Staff",
   "owner": ""
  },
  {
   "phase": "post",
   "section": "Registration Desk",
   "item": "Collect A5 Stand",
   "owner": ""
  },
  {
   "phase": "pre",
   "section": "Registration Desk",
   "item": "Keep Hard Boards & Pens",
   "owner": ""
  },
  {
   "phase": "day",
   "section": "Registration Desk",
   "item": "Handover: 1. Guest List 2. Host List 3. Hard Boards 4. Marker & Pens 5. Badges",
   "owner": ""
  },
  {
   "phase": "post",
   "section": "Registration Desk",
   "item": "Collect: 1. Badges 2. Pens 3. Hard Board 4. Lanyards 5. Markers 6. Visiting Cards",
   "owner": ""
  },
  {
   "phase": "pre",
   "section": "Registration Desk",
   "item": "Branding (3x6 Standee)",
   "owner": ""
  },
  {
   "phase": "day",
   "section": "Registration Desk",
   "item": "Welcome Tags with Lanyards",
   "owner": ""
  },
  {
   "phase": "pre",
   "section": "Registration Desk",
   "item": "Print greeting card",
   "owner": ""
  },
  {
   "phase": "day",
   "section": "Registration Desk",
   "item": "Secure Giveaways",
   "owner": ""
  },
  {
   "phase": "pre",
   "section": "Registration Desk",
   "item": "Call Clients for Final Status",
   "owner": ""
  },
  {
   "phase": "day",
   "section": "Registration Desk",
   "item": "3x6 Welcome Standee",
   "owner": ""
  },
  {
   "phase": "day",
   "section": "Registration Desk",
   "item": "Fish Bowl",
   "owner": ""
  },
  {
   "phase": "day",
   "section": "Registration Desk",
   "item": "Mints Bowl",
   "owner": ""
  },
  {
   "phase": "day",
   "section": "Registration Desk",
   "item": "Greeting Cards",
   "owner": ""
  },
  {
   "phase": "day",
   "section": "Registration Desk",
   "item": "Tent Cards",
   "owner": ""
  },
  {
   "phase": "day",
   "section": "Registration Desk",
   "item": "Welcome Kit",
   "owner": ""
  },
  {
   "phase": "day",
   "section": "Registration Desk",
   "item": "Feedback Form (After 08:30PM)",
   "owner": ""
  },
  {
   "phase": "pre",
   "section": "Venue",
   "item": "Book Venue",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Venue",
   "item": "Active Signages",
   "owner": "Kannha"
  },
  {
   "phase": "pre",
   "section": "Venue",
   "item": "Presentation Remote",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Venue",
   "item": "Cluster Set-up",
   "owner": "Kannha"
  },
  {
   "phase": "post",
   "section": "Venue",
   "item": "Collect: Clicker",
   "owner": "Kannha"
  },
  {
   "phase": "pre",
   "section": "Venue",
   "item": "Coasters",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Venue",
   "item": "Water Bottles",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Venue",
   "item": "Stationary",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Venue",
   "item": "LED/Projector Check with Laptops & Mic working (Audio & Video Testing)",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Venue",
   "item": "Welcome Slides",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Venue",
   "item": "8x7 BackDrop",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Venue",
   "item": "5x8 Selfie Stand",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Venue",
   "item": "Chips/Snacks on Table",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Venue",
   "item": "3x6 Standee",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Venue",
   "item": "Coasters",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Venue",
   "item": "Tent Cards",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Venue",
   "item": "Clicker",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Venue",
   "item": "Emcee",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Venue",
   "item": "Selfie Props",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Venue",
   "item": "Table Top Branding (Pot & Props)",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Venue",
   "item": "LED Check with HDMI",
   "owner": "Kannha"
  },
  {
   "phase": "pre",
   "section": "Demo Station",
   "item": "Demo Stand Design",
   "owner": ""
  },
  {
   "phase": "day",
   "section": "Demo Station",
   "item": "Rectangle Table With Cloth & Power Extension",
   "owner": ""
  },
  {
   "phase": "post",
   "section": "Demo Station",
   "item": "Collect the Screen",
   "owner": ""
  },
  {
   "phase": "day",
   "section": "Demo Station",
   "item": "LED is placed",
   "owner": ""
  },
  {
   "phase": "post",
   "section": "Demo Station",
   "item": "A5 Stand",
   "owner": ""
  },
  {
   "phase": "day",
   "section": "Demo Station",
   "item": "Demo Station Printout with stand",
   "owner": ""
  },
  {
   "phase": "day",
   "section": "Demo Station",
   "item": "Diary & Pen Set",
   "owner": ""
  },
  {
   "phase": "day",
   "section": "Tea, Coffee, Cookies with Sandwich",
   "item": "Serving on Time (06:00 PM-07:30 PM)",
   "owner": "Hotel / Kannha"
  },
  {
   "phase": "day",
   "section": "Soft Drinks / Welcome Drink",
   "item": "Placing Time 06:00 PM",
   "owner": "Hotel / Kannha"
  },
  {
   "phase": "pre",
   "section": "Hard Drinks",
   "item": "Indri / Budweiser / Tanqueray",
   "owner": "Hotel / Kannha"
  },
  {
   "phase": "day",
   "section": "Hard Drinks",
   "item": "Placing Time 08:40 PM",
   "owner": "Hotel / Kannha"
  },
  {
   "phase": "day",
   "section": "Starters",
   "item": "Placing Time 07:30 PM",
   "owner": "Hotel / Kannha"
  },
  {
   "phase": "day",
   "section": "Buffet",
   "item": "Serving Time 09:00 PM",
   "owner": "Hotel / Kannha"
  },
  {
   "phase": "day",
   "section": "Buffet",
   "item": "(Signage are placed on tables, LED, Out side the restaurant)",
   "owner": "Hotel / Kannha"
  },
  {
   "phase": "pre",
   "section": "Corporate Giveaway",
   "item": "Order the Corp Giveaway",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Corporate Giveaway",
   "item": "Put Giveaway in Carrybag with Leaflet",
   "owner": "Kannha"
  },
  {
   "phase": "post",
   "section": "Corporate Giveaway",
   "item": "Collect: Leftover Giveaways",
   "owner": "Kannha"
  },
  {
   "phase": "pre",
   "section": "Corporate Giveaway",
   "item": "Order Carry Bag for Giveaway",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Corporate Giveaway",
   "item": "Apply sticker on Giveaway Carry Bag",
   "owner": "Kannha"
  },
  {
   "phase": "pre",
   "section": "Corporate Giveaway",
   "item": "Apply sticker on Gift Carry Bag",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Corporate Giveaway",
   "item": "Handed Over when they were leaving for Dinner also asking Feedback",
   "owner": "Kannha"
  },
  {
   "phase": "day",
   "section": "Cab Service (Drop)",
   "item": "Call Cab Cordinator to confirm the cabs availability for drop",
   "owner": "Kannha"
  }
 ]
};
