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

app.use(cors());
app.use(express.json());

// Test route
app.get('/', (req, res) => {
  res.send('Students Life Lessons Server is Running!');
});

// ---------------------------
// 2. MONGODB CONNECTION
// ---------------------------
const uri = "mongodb+srv://Students-life-lessons-backend:8FypPXTV6qWm4DHg@website0.ahtmawh.mongodb.net/?appName=website0";

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});

// ---------------------------
// 3. JWT GENERATE API
// ---------------------------
app.post("/jwt", (req, res) => {
  const user = req.body;
  const token = jwt.sign(user, process.env.JWT_SECRET, { expiresIn: "7d" });
  res.send({ token });
});

// ---------------------------
// 4. VERIFY TOKEN MIDDLEWARE
// ---------------------------
function verifyToken(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).send({ message: "Unauthorized" });

  const token = auth.split(" ")[1];
  jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
    if (err) return res.status(403).send({ message: "Forbidden" });
    req.decoded = decoded;
    next();
  });
}

// ---------------------------
// 5. VERIFY ADMIN MIDDLEWARE
// ---------------------------
async function verifyAdmin(req, res, next) {
  const email = req.decoded.email;
  const user = await userCollection.findOne({ email });

  if (user?.role !== "admin") {
    return res.status(403).send({ message: "Admin Only" });
  }
  next();
}

// ---------------------------
// 6. DATABASE + COLLECTIONS
// ---------------------------
async function run() {
  try {
    await client.connect();
    console.log("MongoDB Connected!");

    const db = client.db("studentsLife");
    userCollection = db.collection("users");
    lessonCollection = db.collection("lessons");
    reportCollection = db.collection("reports");

    // ----------------------------------------
    // 7. USERS API
    // ----------------------------------------

    // Save User (Register)
    app.post("/users", async (req, res) => {
      const user = req.body;
      const exists = await userCollection.findOne({ email: user.email });
      if (exists) return res.send({ message: "User exists" });

      user.role = "user";
      user.isPremium = false;

      const result = await userCollection.insertOne(user);
      res.send(result);
    });

    // Get User Role
    app.get("/users/role/:email", verifyToken, async (req, res) => {
      const email = req.params.email;
      const user = await userCollection.findOne({ email });
      res.send({
        role: user?.role,
        isPremium: user?.isPremium
      });
    });

    // Make Admin
    app.patch("/users/make-admin/:id", verifyToken, verifyAdmin, async (req, res) => {
      const id = req.params.id;
      const result = await userCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: { role: "admin" } }
      );
      res.send(result);
    });

    // Upgrade Premium
    app.patch("/users/premium/:email", verifyToken, async (req, res) => {
      const email = req.params.email;
      const result = await userCollection.updateOne(
        { email },
        { $set: { isPremium: true } }
      );
      res.send(result);
    });


    // ----------------------------------------
    // 8. LESSONS API
    // ----------------------------------------

    // Add Lesson
    app.post("/lessons", verifyToken, async (req, res) => {
      const lesson = req.body;
      lesson.createdAt = new Date();
      lesson.views = Math.floor(Math.random() * 10000);

      const result = await lessonCollection.insertOne(lesson);
      res.send(result);
    });

    // Get Public Lessons
    app.get("/lessons/public", async (req, res) => {
      const data = await lessonCollection.find({ visibility: "public" }).toArray();
      res.send(data);
    });

    // Get Single Lesson
    app.get("/lessons/:id", async (req, res) => {
      const id = req.params.id;
      const data = await lessonCollection.findOne({ _id: new ObjectId(id) });
      res.send(data);
    });

    // Get My Lessons
    app.get("/lessons/my/:email", verifyToken, async (req, res) => {
      const email = req.params.email;
      const data = await lessonCollection.find({ creatorEmail: email }).toArray();
      res.send(data);
    });

    // Delete Lesson
    app.delete("/lessons/:id", verifyToken, async (req, res) => {
      const id = req.params.id;
      const result = await lessonCollection.deleteOne({ _id: new ObjectId(id) });
      res.send(result);
    });


    // ----------------------------------------
    // 9. REPORT SYSTEM
    // ----------------------------------------
    app.post("/reports", verifyToken, async (req, res) => {
      const report = req.body;
      report.date = new Date();

      const result = await reportCollection.insertOne(report);
      res.send(result);
    });

    // ----------------------------------------
    // 10. ADMIN APIs
    // ----------------------------------------

    // Get All Users (ADMIN)
    app.get("/admin/users", verifyToken, verifyAdmin, async (req, res) => {
      const users = await userCollection.find().toArray();
      res.send(users);
    });

    // Get All Lessons (ADMIN)
    app.get("/admin/lessons", verifyToken, verifyAdmin, async (req, res) => {
      const lessons = await lessonCollection.find().toArray();
      res.send(lessons);
    });

    // Get All Reports (ADMIN)
    app.get("/admin/reports", verifyToken, verifyAdmin, async (req, res) => {
      const reports = await reportCollection.find().toArray();
      res.send(reports);
    });

  } catch (error) {
    console.log(error);
  }
}
run().catch(console.dir);

// ---------------------------
// 11. SERVER LISTEN
// ---------------------------
app.listen(port, () => {
  console.log(`Server running on port: ${port}`);
});
 