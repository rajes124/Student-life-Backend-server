// ---------------------------
// 1. IMPORTS & SETUP
// ---------------------------
const express = require("express");
const cors = require("cors");
const jwt = require("jsonwebtoken");
require("dotenv").config();
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');

const app = express();
const port = process.env.PORT || 3000;

// CORS – শুধু তোমার বর্তমান frontend URL গুলো রাখলাম
const allowedOrigins = [
  "http://localhost:5173",           // Development
  "http://localhost:3000",           // যদি React dev server অন্য পোর্টে চলে
  "https://student-life-lessons.netlify.app",  // তোমার নতুন Netlify URL দাও এখানে
  // প্রয়োজনে আরো যোগ করতে পারো, উদাহরণ: "https://www.studentlifelessons.com"
];

app.use(cors({
  origin: (origin, callback) => {
    // allow requests with no origin (like mobile apps or curl)
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error("Not allowed by CORS")); 
    }
  },
  credentials: true
}));

app.use(express.json());

// Test route
app.get('/', (req, res) => {
  res.send('Student Life Lessons Server is Running!');
});

// ---------------------------
// 2. MONGODB CONNECTION
// ---------------------------
const uri = `mongodb+srv://Students-life-lessons-backend:${process.env.DB_PASS}@website0.ahtmawh.mongodb.net/?appName=website0`;

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});

// ---------------------------
// 3. JWT GENERATE
// ---------------------------
app.post("/jwt", (req, res) => {
  const user = req.body;
  const token = jwt.sign(user, process.env.JWT_SECRET, { expiresIn: "7d" });
  res.send({ token });
});

// ---------------------------
// 4. VERIFY TOKEN MIDDLEWARE
// ---------------------------
const verifyToken = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).send({ message: "Unauthorized access" });
  }

  const token = authHeader.split(" ")[1];
  jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
    if (err) {
      return res.status(403).send({ message: "Forbidden access" });
    }
    req.decoded = decoded;
    next();
  });
};

// ---------------------------
// 5. VERIFY ADMIN MIDDLEWARE
// ---------------------------
const verifyAdmin = async (req, res, next) => {
  const email = req.decoded.email;
  const user = await userCollection.findOne({ email });
  if (!user || user.role !== "admin") {
    return res.status(403).send({ message: "Admin access required" });
  }
  next();
};

// ---------------------------
// 6. DATABASE + COLLECTIONS
// ---------------------------
let userCollection, lessonCollection, reportCollection, favoriteCollection;

async function run() {
  try {
    await client.connect();
    console.log("MongoDB Connected Successfully!");

    const db = client.db("studentsLife");
    userCollection = db.collection("users");
    lessonCollection = db.collection("lessons");
    reportCollection = db.collection("reports");
    favoriteCollection = db.collection("favorites");

    // Unique index for favorites (একই ইউজার একই লেসন বারবার ফেভারিট করতে পারবে না)
    await favoriteCollection.createIndex({ lessonId: 1, userEmail: 1 }, { unique: true });

    // ========================================
    // 7. USERS ROUTES
    // ========================================

    // Register / Login (Google + Email)
    app.post("/users", async (req, res) => {
      const user = req.body;
      const query = { email: user.email };
      const existing = await userCollection.findOne(query);

      if (existing) {
        // Premium status আপডেট করা যায় Stripe থেকে এলে
        if (user.isPremium !== undefined) {
          await userCollection.updateOne(query, { $set: { isPremium: user.isPremium } });
        }
        return res.send({ message: "User already exists", insertedId: null });
      }

      const newUser = {
        email: user.email,
        name: user.displayName || user.name || "Anonymous",
        photoURL: user.photoURL || "",
        role: "user",
        isPremium: user.isPremium || false,
        createdAt: new Date()
      };

      const result = await userCollection.insertOne(newUser);
      res.send(result);
    });

    // Get user role + premium status
    app.get("/users/role/:email", async (req, res) => {
      const email = req.params.email;
      const user = await userCollection.findOne({ email });
      res.send({
        role: user?.role || "user",
        isPremium: user?.isPremium || false,
        name: user?.name,
        photoURL: user?.photoURL
      });
    });

    // Upgrade to premium (Stripe webhook থেকে কল হবে)
    app.patch("/users/premium/:email", verifyToken, async (req, res) => {
      const email = req.params.email;
      const result = await userCollection.updateOne(
        { email },
        { $set: { isPremium: true } }
      );
      res.send(result);
    });

    // Make someone admin (admin only)
    app.patch("/users/make-admin/:id", verifyToken, verifyAdmin, async (req, res) => {
      const id = req.params.id;
      const result = await userCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: { role: "admin" } }
      );
      res.send(result);
    });

    // ========================================
    // 8. LESSONS ROUTES
    // ========================================

    // Create lesson
    app.post("/lessons", verifyToken, async (req, res) => {
      const lesson = req.body;
      lesson.createdAt = new Date();
      lesson.views = Math.floor(Math.random() * 10000) + 1000; // আরো বাস্তবসম্মত
      lesson.favoritesCount = 0;
      lesson.likesCount = 0;

      const result = await lessonCollection.insertOne(lesson);
      res.send(result);
    });

    // Public lessons with search, filter, sort & pagination
    app.get("/lessons/public", async (req, res) => {
      const {
        search = "",
        category = "all",
        tone = "all",
        sort = "newest",
        page = 1,
        limit = 12
      } = req.query;

      const skip = (Number(page) - 1) * Number(limit);

      let query = { visibility: "Public" };

      if (search) {
        query.$or = [
          { title: { $regex: search, $options: "i" } },
          { description: { $regex: search, $options: "i" } }
        ];
      }
      if (category !== "all") query.category = category;
      if (tone !== "all") query.emotionalTone = tone;

      let sortObj = { createdAt: -1 };
      if (sort === "mostSaved") sortObj = { favoritesCount: -1, createdAt: -1 };
      if (sort === "mostViewed") sortObj = { views: -1 };

      const lessons = await lessonCollection
        .find(query)
        .sort(sortObj)
        .skip(skip)
        .limit(Number(limit))
        .toArray();

      // Populate creator info
      const populated = await Promise.all(
        lessons.map(async (lesson) => {
          const creator = await userCollection.findOne(
            { email: lesson.creatorEmail },
            { projection: { name: 1, photoURL: 1 } }
          );
          return {
            ...lesson,
            creator: {
              name: creator?.name || "Anonymous",
              photoURL: creator?.photoURL || ""
            }
          };
        })
      );

      const total = await lessonCollection.countDocuments(query);

      res.send({
        lessons: populated,
        totalPages: Math.ceil(total / Number(limit)),
        currentPage: Number(page),
        totalLessons: total
      });
    });

    // Single lesson details
    app.get("/lessons/:id", async (req, res) => {
      const { id } = req.params;
      const lesson = await lessonCollection.findOne({ _id: new ObjectId(id) });

      if (!lesson) return res.status(404).send({ message: "Lesson not found" });

      const creator = await userCollection.findOne(
        { email: lesson.creatorEmail },
        { projection: { name: 1, photoURL: 1 } }
      );

      res.send({
        ...lesson,
        creator: {
          name: creator?.name || "Anonymous",
          photoURL: creator?.photoURL || ""
        }
      });
    });

    // My lessons (logged in user)
    app.get("/lessons/my/:email", verifyToken, async (req, res) => {
      const email = req.params.email;
      if (req.decoded.email !== email) {
        return res.status(403).send({ message: "Forbidden" });
      }
      const lessons = await lessonCollection
        .find({ creatorEmail: email })
        .sort({ createdAt: -1 })
        .toArray();
      res.send(lessons);
    });

    // Delete own lesson
    app.delete("/lessons/:id", verifyToken, async (req, res) => {
      const { id } = req.params;
      const lesson = await lessonCollection.findOne({ _id: new ObjectId(id) });

      if (!lesson) return res.status(404).send({ message: "Not found" });
      if (lesson.creatorEmail !== req.decoded.email && req.decoded.role !== "admin") {
        return res.status(403).send({ message: "Forbidden" });
      }

      const result = await lessonCollection.deleteOne({ _id: new ObjectId(id) });
      res.send(result);
    });

    // ========================================
    // 9. FAVORITES (Save / Unsave)
    // ========================================
    app.post("/favorites/toggle", verifyToken, async (req, res) => {
      const { lessonId, userEmail } = req.body;

      const filter = { lessonId, userEmail };
      const existing = await favoriteCollection.findOne(filter);

      if (existing) {
        await favoriteCollection.deleteOne({ _id: existing._id });
        await lessonCollection.updateOne(
          { _id: new ObjectId(lessonId) },
          { $inc: { favoritesCount: -1 } }
        );
        return res.send({ action: "removed" });
      } else {
        await favoriteCollection.insertOne({ ...filter, createdAt: new Date() });
        await lessonCollection.updateOne(
          { _id: new ObjectId(lessonId) },
          { $inc: { favoritesCount: 1 } }
        );
        return res.send({ action: "added" });
      }
    });

    // ========================================
    // 10. REPORT & ADMIN PANEL
    // ========================================
    app.post("/reports", verifyToken, async (req, res) => {
      const report = { ...req.body, date: new Date() };
      const result = await reportCollection.insertOne(report);
      res.send(result);
    });

    // Admin routes
    app.get("/admin/users", verifyToken, verifyAdmin, async (req, res) => {
      const users = await userCollection.find({}).toArray();
      res.send(users);
    });

    app.get("/admin/lessons", verifyToken, verifyAdmin, async (req, res) => {
      const lessons = await lessonCollection.find({}).toArray();
      res.send(lessons);
    });

    app.get("/admin/reports", verifyToken, verifyAdmin, async (req, res) => {
      const reports = await reportCollection.find({}).sort({ date: -1 }).toArray();
      res.send(reports);
    });

  } catch (err) {
    console.error("MongoDB connection error:", err);
  }
}

run().catch(console.dir);

// ---------------------------
// SERVER START
// ---------------------------
app.listen(port, () => {
  console.log(`Student Life Lessons server running on port ${port}`);
});